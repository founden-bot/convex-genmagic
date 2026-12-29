import { defineApp } from "convex/server";
import { v } from "convex/values";
import genmagic from "@genmagic/convex/convex.config.js";

const app = defineApp({ env: { GENMAGIC_API_KEY: v.string() } });
app.use(genmagic, { env: { GENMAGIC_API_KEY: app.env.GENMAGIC_API_KEY } });

export default app;
