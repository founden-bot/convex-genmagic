import { createFunctionHandle } from "convex/server";
import type { FunctionReference, GenericActionCtx, GenericDataModel, GenericMutationCtx, GenericQueryCtx } from "convex/server";
import { v, type Infer } from "convex/values";
import type { ComponentApi } from "../component/_generated/component.js";

type QueryCtx = Pick<GenericQueryCtx<GenericDataModel>, "runQuery">;
type MutationCtx = Pick<GenericMutationCtx<GenericDataModel>, "runMutation">;
type ActionCtx = Pick<GenericActionCtx<GenericDataModel>, "runAction">;

/** What every request can carry. */
type Common = {
  /** Make nothing when it would cost more than this many US cents: it then ends as failed with errorCode "price_above_max", unpaid. */
  maxCostCents?: number;
  /** Your own id for the customer it is for, so that GenMagic can tell you what each of them cost. This one is sent to GenMagic; use an id that says nothing about the person. */
  customer?: string;
};

export type Short = Common & {
  /** Seconds, 10 to 90 (30 when you leave it out). A script of your own lasts as long as it takes to read. */
  duration?: number;
  aspectRatio?: "9:16" | "16:9" | "1:1";
  /** The language it is told in. Without it, the language of what you send. */
  language?: string;
  /** Up to 4 pictures of a person, character, product or place that has to be recognised: https or data:image addresses. */
  images?: string[];
  /** The narrator, for example "deep", "storyteller" or "lively". Without it, one that suits the story. */
  voice?: string;
  /** The music under the voice, or "none". Without it, one that suits the story. */
  music?: string;
  captions?: boolean;
  /** The model that films the scenes. */
  videoModel?: string;
  /** What the scenes are filmed at. 480p costs less. */
  resolution?: "480p" | "720p";
} & (
    | { /** A subject, notes, or the link of an article: a script is written from it. */ idea: string; script?: undefined }
    | { /** A finished script, read word for word. */ script: string; idea?: undefined }
  );

export type Clip = Common & {
  prompt: string;
  /** A model id from https://genmagic.co/api/v1/models?category=video. Leave it out for the usual one. */
  model?: string;
  /** Seconds, one of the lengths the model makes. */
  duration?: number;
  aspectRatio?: "16:9" | "9:16" | "1:1";
  resolution?: string;
  generateAudio?: boolean;
  /** The picture the clip opens on: an https or data:image address. */
  image?: string;
  /** The picture the clip ends on, for a model that takes one. */
  lastFrame?: string;
  /** Pictures of characters, objects or a look the clip keeps. */
  references?: string[];
};

export type OnComplete = FunctionReference<"mutation", "internal" | "public", { videoId: string; status: "completed" | "failed"; context?: any }, null>;

type Tracking = {
  /** Your own id for whom it is made, for `list`. It stays in your Convex backend. */
  owner?: string;
  /** A mutation of yours that runs once when the video is ready or has failed. Its arguments are `vOnCompleteArgs`. */
  onComplete?: OnComplete;
  /** Handed to `onComplete` as it is. */
  context?: unknown;
};

/** The arguments of an `onComplete` mutation. */
export const vOnCompleteArgs = {
  videoId: v.string(),
  status: v.union(v.literal("completed"), v.literal("failed")),
  context: v.optional(v.any()),
};
const onCompleteArgs = v.object(vOnCompleteArgs);
export type OnCompleteArgs = Infer<typeof onCompleteArgs>;

/** The names the API uses, and nothing that was left out. */
function asSent(values: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(values)
      .filter(([, value]) => value !== undefined)
      .map(([name, value]) => [name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`), value]),
  );
}

/**
 * Finished shorts and single clips from GenMagic, as rows your queries can watch.
 *
 * ```ts
 * const genmagic = new GenMagic(components.genmagic);
 * const videoId = await genmagic.createShort(ctx, { idea: "Why octopuses have three hearts", duration: 30, owner: userId });
 * const video = await genmagic.get(ctx, videoId);
 * ```
 */
export class GenMagic {
  constructor(public component: ComponentApi) {}

  /** One whole narrated video from an idea, a script or an article's link. Answers with its id at once. */
  async createShort(ctx: MutationCtx, short: Short & Tracking): Promise<string> {
    return await this.start(ctx, "short", short);
  }

  /** One clip from a prompt, and from pictures if you send them. Answers with its id at once. */
  async createClip(ctx: MutationCtx, clip: Clip & Tracking): Promise<string> {
    return await this.start(ctx, "clip", clip);
  }

  /** What a short would cost, in US cents. It starts nothing. */
  async priceOfShort(ctx: ActionCtx, short: Short) {
    return await ctx.runAction(this.component.videos.priceOfShort, { request: asSent(short) });
  }

  /** One video, or null. Inside a query of yours it is live. Check that it belongs to whoever asks: `owner` says whose it is. */
  async get(ctx: QueryCtx, videoId: string) {
    return await ctx.runQuery(this.component.videos.get, { id: videoId });
  }

  /** The newest first, up to `limit` (50, at most 200). Without `owner` it answers with everybody's. */
  async list(ctx: QueryCtx, options: { owner?: string; limit?: number } = {}) {
    return await ctx.runQuery(this.component.videos.list, options);
  }

  /** Starts a failed video again with what was asked the first time, for example after you added credit. */
  async retry(ctx: MutationCtx, videoId: string) {
    return await ctx.runMutation(this.component.videos.retry, { id: videoId });
  }

  /** Forgets a video in your backend. */
  async remove(ctx: MutationCtx, videoId: string) {
    return await ctx.runMutation(this.component.videos.remove, { id: videoId });
  }

  private async start(ctx: MutationCtx, kind: "short" | "clip", { owner, onComplete, context, ...request }: (Short | Clip) & Tracking) {
    return await ctx.runMutation(this.component.videos.start, {
      kind,
      request: asSent(request),
      ...(owner === undefined ? {} : { owner }),
      ...(context === undefined ? {} : { context }),
      ...(onComplete ? { onComplete: await createFunctionHandle(onComplete) } : {}),
    });
  }
}
