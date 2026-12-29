import { v, type Infer } from "convex/values";
import type { FunctionHandle } from "convex/server";
import { action, internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server.js";
import type { MutationCtx } from "./_generated/server.js";
import { internal } from "./_generated/api.js";
import type { Doc, Id } from "./_generated/dataModel.js";
import { kind, status, videoFields } from "./schema.js";
import { call, worthAskingAgain, type Answer } from "./api.js";

const SECOND = 1000;
/** A short that waits for credit goes on by itself for a day at GenMagic, so a video is given up only after that. */
const GIVE_UP_AFTER = 26 * 60 * 60 * SECOND;
/** GenMagic remembers an idempotency key for a day. One it never answered for is given up long before, so it cannot be made twice. */
const GIVE_UP_UNANSWERED_AFTER = 6 * 60 * 60 * SECOND;

const video = v.object({ _id: v.id("videos"), _creationTime: v.number(), ...videoFields });

const news = {
  jobId: v.optional(v.string()),
  status: v.optional(status),
  stage: v.optional(v.string()),
  scenesReady: v.optional(v.number()),
  scenesTotal: v.optional(v.number()),
  title: v.optional(v.string()),
  script: v.optional(v.string()),
  url: v.optional(v.string()),
  durationSeconds: v.optional(v.number()),
  costCents: v.optional(v.number()),
  errorCode: v.optional(v.string()),
  errorMessage: v.optional(v.string()),
  customerMessage: v.optional(v.string()),
  payUrl: v.optional(v.string()),
};
const newsObject = v.object(news);
type News = Infer<typeof newsObject>;

const isOver = (row: Doc<"videos">) => row.status === "completed" || row.status === "failed";

function shown({ onComplete: _handle, context: _context, round: _round, turn: _turn, quiet: _quiet, askedAt: _askedAt, ...row }: Doc<"videos">) {
  return row;
}

/** How long until the next look: often while something can change soon, rarely while it waits for somebody. */
function wait(row: Pick<Doc<"videos">, "status" | "jobId" | "quiet">): number {
  if (row.status === "waiting_for_credit") return 5 * 60 * SECOND;
  if (!row.jobId) return Math.min(60 * 2 ** row.quiet, 15 * 60) * SECOND;
  return Math.min(5 + 5 * row.quiet, 30) * SECOND;
}

async function finish(ctx: MutationCtx, row: Doc<"videos">, how: News & { status: "completed" | "failed" }) {
  await ctx.db.patch("videos", row._id, { ...how, stage: undefined, turn: row.turn + 1 });
  if (row.onComplete) {
    await ctx.scheduler.runAfter(
      0,
      row.onComplete as FunctionHandle<"mutation", { videoId: string; status: "completed" | "failed"; context?: unknown }>,
      { videoId: row._id, status: how.status, ...(row.context === undefined ? {} : { context: row.context }) },
    );
  }
}

/**
 * Starts a video. It is a mutation, so it belongs to the transaction it is called in: when your own mutation is rolled
 * back, nothing is made and nothing is paid.
 */
export const start = mutation({
  args: {
    kind,
    request: v.any(),
    owner: v.optional(v.string()),
    onComplete: v.optional(v.string()),
    context: v.optional(v.any()),
  },
  returns: v.id("videos"),
  handler: async (ctx, args): Promise<Id<"videos">> => {
    const id = await ctx.db.insert("videos", { ...args, status: "queued", round: 1, turn: 0, quiet: 0, askedAt: Date.now() });
    await ctx.scheduler.runAfter(0, internal.videos.look, { id, turn: 0 });
    return id;
  },
});

/** Starts a failed video again, with what was asked the first time. */
export const retry = mutation({
  args: { id: v.id("videos") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const row = await ctx.db.get("videos", id);
    if (!row) throw new Error("No video with this id.");
    if (row.status !== "failed") throw new Error("Only a failed video can be started again.");
    const turn = row.turn + 1;
    await ctx.db.patch("videos", id, {
      status: "queued", round: row.round + 1, turn, quiet: 0, askedAt: Date.now(),
      jobId: undefined, stage: undefined, scenesReady: undefined, scenesTotal: undefined, title: undefined, script: undefined, url: undefined,
      durationSeconds: undefined, costCents: undefined, errorCode: undefined, errorMessage: undefined, customerMessage: undefined, payUrl: undefined,
    });
    await ctx.scheduler.runAfter(0, internal.videos.look, { id, turn });
    return null;
  },
});

/** Forgets a video here. One that is being made is still finished, and paid, at GenMagic. */
export const remove = mutation({
  args: { id: v.id("videos") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    if (await ctx.db.get("videos", id)) await ctx.db.delete("videos", id);
    return null;
  },
});

export const get = query({
  args: { id: v.id("videos") },
  returns: v.union(v.null(), video),
  handler: async (ctx, { id }) => {
    const row = await ctx.db.get("videos", id);
    return row ? shown(row) : null;
  },
});

/** The newest first. Without `owner`, everybody's. */
export const list = query({
  args: { owner: v.optional(v.string()), limit: v.optional(v.number()) },
  returns: v.array(video),
  handler: async (ctx, { owner, limit }) => {
    const rows = owner === undefined ? ctx.db.query("videos") : ctx.db.query("videos").withIndex("by_owner", (q) => q.eq("owner", owner));
    return (await rows.order("desc").take(Math.max(1, Math.min(limit ?? 50, 200)))).map(shown);
  },
});

/** What a short would cost. It starts nothing and costs nothing. */
export const priceOfShort = action({
  args: { request: v.any() },
  returns: v.object({ cents: v.number(), seconds: v.number(), scenes: v.number(), model: v.string() }),
  handler: async (_ctx, { request }) => {
    const answer = await call("POST", "/shorts", { body: { ...request, estimate_only: true } });
    if (answer.error) throw new Error(`${answer.error.code}: ${answer.error.message}`);
    const { estimated_cost_cents: cents, estimated_seconds: seconds, estimated_scenes: scenes, model } = answer.body;
    return { cents: Number(cents), seconds: Number(seconds), scenes: Number(scenes), model: String(model) };
  },
});

/**
 * The clock of one video. It books its own next turn before the request goes out, so an action that is lost on the way
 * (Convex runs a scheduled action at most once) is made up for by the turn after it.
 */
export const look = internalMutation({
  args: { id: v.id("videos"), turn: v.number() },
  returns: v.null(),
  handler: async (ctx, { id, turn }) => {
    const row = await ctx.db.get("videos", id);
    if (!row || isOver(row) || row.turn !== turn) return null;
    if (Date.now() - row.askedAt > (row.jobId ? GIVE_UP_AFTER : GIVE_UP_UNANSWERED_AFTER)) {
      await finish(ctx, row, { status: "failed", errorCode: "timed_out", errorMessage: row.jobId ? "No result came within a day." : "GenMagic could not be reached for six hours." });
      return null;
    }
    await ctx.db.patch("videos", id, { turn: turn + 1, quiet: row.quiet + 1 });
    await ctx.scheduler.runAfter(0, internal.videos.ask, { id, round: row.round });
    await ctx.scheduler.runAfter(wait(row), internal.videos.look, { id, turn: turn + 1 });
    return null;
  },
});

export const row = internalQuery({
  args: { id: v.id("videos") },
  returns: v.union(v.null(), v.object({ kind, request: v.any(), jobId: v.optional(v.string()), round: v.number(), over: v.boolean() })),
  handler: async (ctx, { id }) => {
    const found = await ctx.db.get("videos", id);
    return found ? { kind: found.kind, request: found.request, jobId: found.jobId, round: found.round, over: isOver(found) } : null;
  },
});

const words = (value: unknown) => (typeof value === "string" && value ? value : undefined);
const figure = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined);

const refusal = (error: NonNullable<Answer["error"]>): News => ({
  status: "failed", errorCode: error.code, errorMessage: error.message, customerMessage: error.customerMessage, payUrl: error.payUrl,
});

function readNews(answer: Answer): News {
  const { body } = answer;
  if (body.status === "failed") return refusal(answer.error ?? { code: "generation_failed", message: "The video could not be made." });
  const scenes = body.scenes && typeof body.scenes === "object" ? (body.scenes as Record<string, unknown>) : {};
  const url = words(body.url);
  const known: News = { scenesReady: figure(scenes.ready), scenesTotal: figure(scenes.total), title: words(body.title), script: words(body.script) };
  if (body.status === "completed" && url) return { ...known, status: "completed", url, durationSeconds: figure(body.duration), costCents: figure(body.cost_cents) };
  if (body.status === "waiting_for_credit") return { ...known, status: "waiting_for_credit", payUrl: words(body.pay_url) };
  return { ...known, status: "processing", stage: words(body.stage) };
}

/** One question to GenMagic: "make this" until it has an id there, then "how is it". */
export const ask = internalAction({
  args: { id: v.id("videos"), round: v.number() },
  returns: v.null(),
  handler: async (ctx, { id, round }): Promise<null> => {
    const found: { kind: "short" | "clip"; request: Record<string, unknown>; jobId?: string; round: number; over: boolean } | null =
      await ctx.runQuery(internal.videos.row, { id });
    if (!found || found.over || found.round !== round) return null;
    const path = found.kind === "short" ? "/shorts" : "/videos";
    let answer: Answer;
    try {
      answer = found.jobId
        ? await call("GET", `${path}/${encodeURIComponent(found.jobId)}`)
        : await call("POST", path, { body: found.request, idempotencyKey: `convex-${id}-${round}` });
    } catch {
      return null;
    }
    if (found.jobId) {
      if (answer.ok) await ctx.runMutation(internal.videos.hear, { id, round, news: readNews(answer) });
      else if (answer.status === 404 && answer.error) await ctx.runMutation(internal.videos.hear, { id, round, news: refusal(answer.error) });
      return null;
    }
    const jobId = answer.ok ? words(answer.body.id) : undefined;
    if (jobId) await ctx.runMutation(internal.videos.hear, { id, round, news: { ...readNews(answer), jobId } });
    else if (answer.error && !worthAskingAgain(answer)) await ctx.runMutation(internal.videos.hear, { id, round, news: refusal(answer.error) });
    return null;
  },
});

/** Writes down what GenMagic said, and only when it says something new. */
export const hear = internalMutation({
  args: { id: v.id("videos"), round: v.number(), news: newsObject },
  returns: v.null(),
  handler: async (ctx, { id, round, news: heard }) => {
    const current = await ctx.db.get("videos", id);
    if (!current || isOver(current) || current.round !== round) return null;
    if (heard.status === "completed" || heard.status === "failed") {
      await finish(ctx, current, { ...heard, status: heard.status });
      return null;
    }
    const fresh = (Object.keys(heard) as (keyof News)[]).filter((field) => heard[field] !== undefined && heard[field] !== current[field]);
    if (fresh.length === 0) return null;
    const turn = current.turn + 1;
    await ctx.db.patch("videos", id, { ...Object.fromEntries(fresh.map((field) => [field, heard[field]])), turn, quiet: 0 });
    await ctx.scheduler.runAfter(wait({ status: heard.status ?? current.status, jobId: heard.jobId ?? current.jobId, quiet: 0 }), internal.videos.look, { id, turn });
    return null;
  },
});
