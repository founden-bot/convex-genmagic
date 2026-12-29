/* eslint-disable */
/**
 * Generated `ComponentApi` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type { FunctionReference } from "convex/server";

/**
 * A utility for referencing a Convex component's exposed API.
 *
 * Useful when expecting a parameter like `components.myComponent`.
 * Usage:
 * ```ts
 * async function myFunction(ctx: QueryCtx, component: ComponentApi) {
 *   return ctx.runQuery(component.someFile.someQuery, { ...args });
 * }
 * ```
 */
export type ComponentApi<Name extends string | undefined = string | undefined> =
  {
    videos: {
      get: FunctionReference<
        "query",
        "internal",
        { id: string },
        null | {
          _creationTime: number;
          _id: string;
          costCents?: number;
          customerMessage?: string;
          durationSeconds?: number;
          errorCode?: string;
          errorMessage?: string;
          jobId?: string;
          kind: "short" | "clip";
          owner?: string;
          payUrl?: string;
          request: any;
          scenesReady?: number;
          scenesTotal?: number;
          script?: string;
          stage?: string;
          status:
            | "queued"
            | "processing"
            | "waiting_for_credit"
            | "completed"
            | "failed";
          title?: string;
          url?: string;
        },
        Name
      >;
      list: FunctionReference<
        "query",
        "internal",
        { limit?: number; owner?: string },
        Array<{
          _creationTime: number;
          _id: string;
          costCents?: number;
          customerMessage?: string;
          durationSeconds?: number;
          errorCode?: string;
          errorMessage?: string;
          jobId?: string;
          kind: "short" | "clip";
          owner?: string;
          payUrl?: string;
          request: any;
          scenesReady?: number;
          scenesTotal?: number;
          script?: string;
          stage?: string;
          status:
            | "queued"
            | "processing"
            | "waiting_for_credit"
            | "completed"
            | "failed";
          title?: string;
          url?: string;
        }>,
        Name
      >;
      priceOfShort: FunctionReference<
        "action",
        "internal",
        { request: any },
        { cents: number; model: string; scenes: number; seconds: number },
        Name
      >;
      remove: FunctionReference<
        "mutation",
        "internal",
        { id: string },
        null,
        Name
      >;
      retry: FunctionReference<
        "mutation",
        "internal",
        { id: string },
        null,
        Name
      >;
      start: FunctionReference<
        "mutation",
        "internal",
        {
          context?: any;
          kind: "short" | "clip";
          onComplete?: string;
          owner?: string;
          request: any;
        },
        string,
        Name
      >;
    };
  };
