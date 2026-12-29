/// <reference types="vite/client" />
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { convexTest } from "convex-test";
import component from "@genmagic/convex/test";
import { api } from "./_generated/api.js";
import schema from "./schema.js";

const modules = import.meta.glob("./**/*.*s");
type Asked = { method: string; path: string; key: string | null; auth: string | null; body: any };
let asked: Asked[] = [];
let answers: (ask: Asked) => { status?: number; body: unknown } | "lost" = () => "lost";

function app() {
  const t = convexTest(schema, modules);
  component.register(t);
  return t;
}
const settle = (t: ReturnType<typeof app>) => t.finishAllScheduledFunctions(vi.runAllTimers, 500);

beforeEach(() => {
  vi.useFakeTimers();
  process.env.GENMAGIC_API_KEY = "test-key";
  asked = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    const ask: Asked = {
      method: init.method ?? "GET",
      path: String(url).replace("https://genmagic.co/api/v1", ""),
      key: headers.get("idempotency-key"),
      auth: headers.get("authorization"),
      body: init.body ? JSON.parse(String(init.body)) : undefined,
    };
    asked.push(ask);
    const answer = answers(ask);
    if (answer === "lost") throw new TypeError("network");
    return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 });
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("an idea becomes a finished short, and the post hears of it once", async () => {
  let looks = 0;
  answers = ({ method }) =>
    method === "POST"
      ? { status: 202, body: { id: "job-1", status: "processing" } }
      : ++looks < 3
        ? { body: { status: "processing", stage: "filming", scenes: { ready: looks, total: 3 } } }
        : { body: { status: "completed", url: "https://files.example/a.mp4", title: "Three hearts", duration: 30, cost_cents: 90, scenes: { ready: 3, total: 3 } } };
  const t = app();
  const postId = await t.mutation(api.videos.publishPost, { title: "Octopus", link: "https://example.com/octopus" });
  await settle(t);
  const post = await t.run((ctx) => ctx.db.get(postId));
  expect(post?.videoUrl).toBe("https://files.example/a.mp4");
  const video = await t.query(api.videos.video, { videoId: post!.videoId! });
  expect(video).toMatchObject({ status: "completed", costCents: 90, title: "Three hearts", scenesTotal: 3 });
  expect(video).not.toHaveProperty("onComplete");
  expect(asked[0]).toMatchObject({ path: "/shorts", auth: "Bearer test-key", body: { idea: "https://example.com/octopus", duration: 30, max_cost_cents: 300 } });
  expect(asked[0].body).not.toHaveProperty("on_complete");
  expect(asked.filter((ask) => ask.method === "POST")).toHaveLength(1);
});

test("a lost answer is asked for again under the same key, so it is paid once", async () => {
  let posts = 0;
  answers = ({ method }) =>
    method === "POST"
      ? ++posts < 3 ? "lost" : { status: 202, body: { id: "job-2", status: "processing" } }
      : { body: { status: "completed", url: "https://files.example/b.mp4" } };
  const t = app();
  const videoId = await t.mutation(api.videos.film, { prompt: "a lighthouse in fog" });
  await settle(t);
  expect(await t.query(api.videos.video, { videoId })).toMatchObject({ status: "completed" });
  const sent = asked.filter((ask) => ask.method === "POST");
  expect(sent).toHaveLength(3);
  expect(new Set(sent.map((ask) => ask.key)).size).toBe(1);
  expect(sent[0].path).toBe("/videos");
});

test("a refusal ends it with its reason, and a retry goes out under a new key", async () => {
  let credit = false;
  answers = ({ method }) =>
    method === "GET"
      ? { body: { status: "completed", url: "https://files.example/c.mp4" } }
      : credit
        ? { status: 202, body: { id: "job-3", status: "processing" } }
        : { status: 402, body: { error: { code: "insufficient_credits", message: "Add credit.", pay_url: "https://genmagic.co/pay" } } };
  const t = app();
  const videoId = await t.mutation(api.videos.readAloud, { script: "Hello there." });
  await settle(t);
  expect(await t.query(api.videos.video, { videoId })).toMatchObject({ status: "failed", errorCode: "insufficient_credits", payUrl: "https://genmagic.co/pay" });
  credit = true;
  await t.mutation(api.videos.again, { videoId });
  await settle(t);
  const video = await t.query(api.videos.video, { videoId });
  expect(video).toMatchObject({ status: "completed" });
  expect(video).not.toHaveProperty("errorCode");
  const keys = asked.filter((ask) => ask.method === "POST").map((ask) => ask.key);
  expect(new Set(keys).size).toBe(2);
});

test("a short that waits for credit goes on by itself", async () => {
  let looks = 0;
  answers = ({ method }) =>
    method === "POST"
      ? { status: 202, body: { id: "job-4", status: "processing" } }
      : ++looks < 4 ? { body: { status: "waiting_for_credit" } } : { body: { status: "completed", url: "https://files.example/d.mp4" } };
  const t = app();
  const videoId = await t.mutation(api.videos.readAloud, { script: "Hello there." });
  await settle(t);
  expect(await t.query(api.videos.video, { videoId })).toMatchObject({ status: "completed" });
});

test("a video nobody ever answers for is given up within six hours, while its key is still remembered", async () => {
  answers = () => "lost";
  const t = app();
  const videoId = await t.mutation(api.videos.film, { prompt: "a lighthouse in fog" });
  await settle(t);
  expect(await t.query(api.videos.video, { videoId })).toMatchObject({ status: "failed", errorCode: "timed_out" });
  expect(asked.length).toBeLessThan(40);
});

test("a price is only asked for", async () => {
  answers = () => ({ body: { object: "short.estimate", estimated_cost_cents: 140, estimated_seconds: 30, estimated_scenes: 5, model: "m" } });
  const t = app();
  expect(await t.action(api.videos.price, { idea: "octopus", duration: 30 })).toEqual({ cents: 140, seconds: 30, scenes: 5, model: "m" });
  expect(asked).toHaveLength(1);
  expect(asked[0].body).toEqual({ idea: "octopus", duration: 30, estimate_only: true });
});
