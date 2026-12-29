/// <reference types="vite/client" />
import type { TestConvex } from "convex-test";
import { componentsGeneric, type GenericSchema, type SchemaDefinition } from "convex/server";
import schema from "./component/schema.js";
import type { ComponentApi } from "./component/_generated/component.js";

const modules = import.meta.glob("./component/**/*.ts");

/**
 * Registers the component with convex-test, for the tests of your own app.
 * @param t what `convexTest` returned
 * @param name the component's name in your convex.config.ts
 */
export function register<Schema extends SchemaDefinition<GenericSchema, boolean>>(t: TestConvex<Schema>, name: string = "genmagic") {
  t.registerComponent(name, schema, modules);
  return componentsGeneric()[name] as unknown as ComponentApi;
}
export default { register, schema, modules };
