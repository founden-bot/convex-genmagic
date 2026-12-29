import { defineComponent } from "convex/server";
import { v } from "convex/values";

export default defineComponent("genmagic", {
  env: { GENMAGIC_API_KEY: v.string() },
});
