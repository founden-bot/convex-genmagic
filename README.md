# GenMagic for Convex

Finished narrated shorts and AI video clips as rows in your Convex backend. You start one inside a mutation, and your React app watches it with an ordinary `useQuery` until the file is there. No webhook to set up, no polling to write, no table of jobs to keep.

- **One call makes a whole video**: `createShort` turns an idea, an article's link or your own script into a cut vertical video with a narrator, filmed scenes, captions and music.
- **Or one clip**: `createClip` films a prompt, or brings a picture to life, on the video model you name.
- **Paid once**: starting is part of your transaction, and a request that is sent again after a lost answer carries the same idempotency key.
- **A ceiling**: `maxCostCents` refuses anything dearer before it is made.

It runs on [GenMagic](https://genmagic.co/developers?utm_source=convex&utm_medium=docs&utm_campaign=convex-component), a prepaid API without a subscription. A new account starts with a little free credit.

## Install

```sh
npm install @genmagic/convex
npx convex env set GENMAGIC_API_KEY
```

The second command asks for the key, which you get at https://genmagic.co/get-api-key?utm_source=convex&utm_medium=docs&utm_campaign=convex-component. Then hand it to the component in `convex/convex.config.ts`:

```ts
import { defineApp } from "convex/server";
import { v } from "convex/values";
import genmagic from "@genmagic/convex/convex.config.js";

const app = defineApp({ env: { GENMAGIC_API_KEY: v.string() } });
app.use(genmagic, { env: { GENMAGIC_API_KEY: app.env.GENMAGIC_API_KEY } });

export default app;
```

The key stays in your deployment's environment. The component never writes it into a table or a scheduled function.

## Make a video of every post

```ts
// convex/posts.ts
import { v } from "convex/values";
import { GenMagic, vOnCompleteArgs } from "@genmagic/convex";
import { components, internal } from "./_generated/api";
import { internalMutation, mutation } from "./_generated/server";

const genmagic = new GenMagic(components.genmagic);

export const publish = mutation({
  args: { title: v.string(), link: v.string() },
  handler: async (ctx, { title, link }) => {
    const postId = await ctx.db.insert("posts", { title, link });
    const videoId = await genmagic.createShort(ctx, {
      idea: link,
      duration: 30,
      maxCostCents: 300,
      onComplete: internal.posts.videoIsReady,
      context: { postId },
    });
    await ctx.db.patch("posts", postId, { videoId });
    return postId;
  },
});

// Runs once, when the video is ready or has failed.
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
```

## Show it while it is made

Export a query of your own, so that you decide who may see which video. This one shows it to the person it was made for, so pass `owner: user.subject` when you start it:

```ts
export const video = query({
  args: { videoId: v.string() },
  handler: async (ctx, { videoId }) => {
    const user = await ctx.auth.getUserIdentity();
    const video = await genmagic.get(ctx, videoId);
    return user && video?.owner === user.subject ? video : null;
  },
});
```

```tsx
const video = useQuery(api.posts.video, { videoId });
if (!video) return null;
if (video.status === "completed") return <video src={video.url} controls />;
if (video.status === "failed") return <p>{video.customerMessage}</p>;
return <p>{video.stage ?? "starting"}: {video.scenesReady ?? 0} of {video.scenesTotal ?? "?"} scenes</p>;
```

## What you can call

`new GenMagic(components.genmagic)` has these methods. The ones that start something take a mutation's or an action's `ctx`.

| Method | What it does |
| --- | --- |
| `createShort(ctx, short)` | A whole video from `idea` or `script`. Answers with its id at once |
| `createClip(ctx, clip)` | One clip from `prompt`, and from `image` or `references` if you send them |
| `priceOfShort(ctx, short)` | `{ cents, seconds, scenes, model }`, from an action. Starts nothing |
| `get(ctx, videoId)` | One video, or `null`. Live in a query |
| `list(ctx, { owner, limit })` | The newest first |
| `retry(ctx, videoId)` | Starts a failed one again, for example after you added credit |
| `remove(ctx, videoId)` | Forgets it in your backend |

Both starters also take `owner` (your own id for whom it is made; it stays in your backend), `onComplete`, `context`, `maxCostCents`, and `customer` (an id GenMagic counts costs under, so you can read what each of your customers cost).

A short takes `duration` (10 to 90 seconds), `aspectRatio`, `language`, `images` (up to 4 pictures of a person or product that has to be recognised), `voice`, `music`, `captions`, `videoModel` and `resolution`. A clip takes `model`, `duration`, `aspectRatio`, `resolution`, `generateAudio`, `image`, `lastFrame` and `references`. The types carry the details.

## What a video looks like

| Field | Meaning |
| --- | --- |
| `status` | `queued`, `processing`, `waiting_for_credit`, `completed` or `failed` |
| `stage`, `scenesReady`, `scenesTotal` | How far a short is: writing, filming, cutting |
| `url`, `title`, `script`, `durationSeconds`, `costCents` | There once it is completed |
| `errorCode`, `errorMessage` | Why it failed, for you |
| `customerMessage` | The same, worded so that you can show it to your user |
| `payUrl` | Where the account's owner adds credit, when credit is what is missing |

A short whose balance runs out half way is `waiting_for_credit` and goes on by itself after a top-up, for up to a day. A scene or a clip that fails is not charged.

## What it costs

You pay GenMagic per video, at the price of the model that films it. Ask first with `priceOfShort`, and set `maxCostCents`. Current prices: https://genmagic.co/shorts-api?utm_source=convex&utm_medium=docs&utm_campaign=convex-component for shorts, https://genmagic.co/video-api-pricing?utm_source=convex&utm_medium=docs&utm_campaign=convex-component for clips.

On the Convex side a short takes a few dozen small function calls from start to finish.

## Test your app without making videos

```ts
import { convexTest } from "convex-test";
import genmagic from "@genmagic/convex/test";

const t = convexTest(schema, modules);
genmagic.register(t);
```

Stub `fetch` and nothing leaves your machine. [example/convex/videos.test.ts](example/convex/videos.test.ts) shows it for a finished video, a lost answer, a refusal and a retry.

## The example

[example/convex](example/convex) is a small backend with every method in use.

```sh
npm install && npm run build
npx convex env set GENMAGIC_API_KEY
npx convex dev
npx convex run videos:price '{"idea":"Why octopuses have three hearts","duration":30}'
npx convex run videos:readAloud '{"script":"Octopuses have three hearts.","resolution":"480p","maxCostCents":50}'
npx convex run videos:videos
```

Questions and problems: open an issue here, or write to hello@genmagic.co. MIT licence.
