import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const kind = v.union(v.literal("short"), v.literal("clip"));

export const status = v.union(
  v.literal("queued"),
  v.literal("processing"),
  v.literal("waiting_for_credit"),
  v.literal("completed"),
  v.literal("failed"),
);

/** What the app may read of a video. */
export const videoFields = {
  kind,
  /** What was asked of the API, as it was sent. */
  request: v.any(),
  /** Your own id for whom it is made. Never sent to GenMagic. */
  owner: v.optional(v.string()),
  status,
  /** A short only: "writing", "filming" or "cutting" while it is on its way. */
  stage: v.optional(v.string()),
  scenesReady: v.optional(v.number()),
  scenesTotal: v.optional(v.number()),
  title: v.optional(v.string()),
  script: v.optional(v.string()),
  url: v.optional(v.string()),
  durationSeconds: v.optional(v.number()),
  costCents: v.optional(v.number()),
  errorCode: v.optional(v.string()),
  /** For you, the developer. */
  errorMessage: v.optional(v.string()),
  /** The same, worded so that you can show it to the person who asked for the video. */
  customerMessage: v.optional(v.string()),
  /** Where the account's owner adds credit, when credit is what is missing. */
  payUrl: v.optional(v.string()),
  /** The video's id at GenMagic, once it was accepted. */
  jobId: v.optional(v.string()),
};

export default defineSchema({
  videos: defineTable({
    ...videoFields,
    onComplete: v.optional(v.string()),
    context: v.optional(v.any()),
    /** Which attempt this is: `retry` starts the next one, under an idempotency key of its own. */
    round: v.number(),
    /** Which look at GenMagic comes next. A scheduled look that carries an older number does nothing. */
    turn: v.number(),
    /** Looks since the last change, for how long to wait until the next. */
    quiet: v.number(),
    askedAt: v.number(),
  }).index("by_owner", ["owner"]),
});
