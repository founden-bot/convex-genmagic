import { v } from "convex/values";
import { GenMagic, vOnCompleteArgs } from "@genmagic/convex";
import { components, internal } from "./_generated/api.js";
import { action, internalMutation, mutation, query } from "./_generated/server.js";

const genmagic = new GenMagic(components.genmagic);

/** Publishes a post and starts its video in the same transaction. */
export const publishPost = mutation({
  args: { title: v.string(), link: v.string() },
  handler: async (ctx, { title, link }) => {
    const postId = await ctx.db.insert("posts", { title, link });
    const videoId = await genmagic.createShort(ctx, {
      idea: link,
      duration: 30,
      maxCostCents: 300,
      onComplete: internal.videos.videoIsReady,
      context: { postId },
    });
    await ctx.db.patch("posts", postId, { videoId });
    return postId;
  },
});

/** Runs once, when the video is ready or has failed. */
export const videoIsReady = internalMutation({
  args: vOnCompleteArgs,
  returns: v.null(),
  handler: async (ctx, { videoId, status, context }) => {
    if (status !== "completed") return null;
    const video = await genmagic.get(ctx, videoId);
    if (video?.url) await ctx.db.patch("posts", context.postId, { videoUrl: video.url });
    return null;
  },
});

/** A script of your own, read word for word. */
export const readAloud = mutation({
  args: { script: v.string(), resolution: v.optional(v.union(v.literal("480p"), v.literal("720p"))), maxCostCents: v.optional(v.number()) },
  handler: async (ctx, args) => await genmagic.createShort(ctx, args),
});

/** One clip from a prompt. */
export const film = mutation({
  args: { prompt: v.string(), model: v.optional(v.string()), duration: v.optional(v.number()), maxCostCents: v.optional(v.number()) },
  handler: async (ctx, args) => await genmagic.createClip(ctx, args),
});

/** Live in React: `useQuery(api.videos.video, { videoId })`. */
export const video = query({
  args: { videoId: v.string() },
  handler: async (ctx, { videoId }) => await genmagic.get(ctx, videoId),
});

export const videos = query({ args: {}, handler: async (ctx) => await genmagic.list(ctx, { limit: 20 }) });

export const again = mutation({ args: { videoId: v.string() }, handler: async (ctx, { videoId }) => await genmagic.retry(ctx, videoId) });

export const price = action({
  args: { idea: v.string(), duration: v.optional(v.number()) },
  handler: async (ctx, args) => await genmagic.priceOfShort(ctx, args),
});
