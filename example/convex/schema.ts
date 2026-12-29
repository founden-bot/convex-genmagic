import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  posts: defineTable({ title: v.string(), link: v.string(), videoId: v.optional(v.string()), videoUrl: v.optional(v.string()) }),
});
