/**
 * The drift test between `openapi.yaml` and the schemas the adapter parses with.
 *
 * The spec is the agreement with whoever implements `deed-poll-api`; the schemas are what this app
 * actually accepts. Nothing keeps two hand-maintained descriptions of one interface in step except a
 * test that reads both, so this one fails on a property renamed at either end, a required field made
 * optional, an enum member added, a path or method the adapter does not call, and a change to the
 * reference format.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import type { z } from "zod";
import { REFERENCE_PATTERN, WIRE_ENUM_SCHEMAS, WIRE_SCHEMAS } from "./wire.js";

const SPEC_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../openapi.yaml");
const spec = parse(readFileSync(SPEC_PATH, "utf8")) as OpenApiSpec;

/**
 * Operations the adapter implements, as `METHOD path`.
 *
 * Compared with the spec's paths in both directions: an endpoint added to the contract with no
 * adapter function, or a call the adapter makes that the contract does not describe, both fail.
 */
const IMPLEMENTED_OPERATIONS = [
  "POST /applications",
  "GET /applications/{id}",
  "POST /applications/{id}/submit",
  "GET /applications/{id}/fee",
  "POST /applications/{id}/payment",
  "GET /applications/{id}/payment",
  "POST /applications/{id}/documents"
];

describe("openapi.yaml and the wire schemas", () => {
  it("should use the document origin without weakening service authentication", () => {
    expect(spec.servers.map(({ url }) => url)).toEqual(["/"]);
    expect(spec.security).toEqual([{ ServiceAuthorization: [] }]);
    expect(spec.components.securitySchemes.ServiceAuthorization).toMatchObject({
      type: "apiKey",
      in: "header",
      name: "ServiceAuthorization"
    });
    for (const item of Object.values(spec.paths)) {
      // No path or operation may silently override the common server/authentication contract.
      expect(item).not.toHaveProperty("servers");
      for (const method of ["get", "put", "post", "delete", "options", "head", "patch", "trace"]) {
        if (item[method] === undefined) continue;
        expect(item[method]).not.toHaveProperty("servers");
        expect(item[method]).not.toHaveProperty("security");
      }
    }
  });

  it("should describe exactly the schemas the adapter parses with", () => {
    const inSpec = Object.keys(spec.components.schemas).sort();
    const inCode = [...Object.keys(WIRE_SCHEMAS), ...WIRE_ENUM_SCHEMAS].sort();

    expect(inCode).toEqual(inSpec);
  });

  it("should describe exactly the operations the adapter calls", () => {
    const inSpec = Object.entries(spec.paths)
      .flatMap(([route, methods]) => Object.keys(methods).map((method) => `${method.toUpperCase()} ${route}`))
      .sort();

    expect([...IMPLEMENTED_OPERATIONS].sort()).toEqual(inSpec);
  });

  for (const [name, schema] of Object.entries(WIRE_SCHEMAS)) {
    describe(name, () => {
      const specSchema = spec.components.schemas[name];

      it("should have the same properties as the spec", () => {
        expect(Object.keys(schema.shape).sort()).toEqual(Object.keys(specSchema.properties ?? {}).sort());
      });

      it("should require the same properties as the spec", () => {
        // An optional zod property accepts `undefined`; a required one does not. That is the same
        // question the spec's `required` list answers, so the two are directly comparable.
        const optionalInCode = Object.entries(schema.shape)
          .filter(([, property]) => (property as z.ZodType).safeParse(undefined).success)
          .map(([key]) => key);
        const optionalInSpec = Object.keys(specSchema.properties ?? {}).filter((key) => !(specSchema.required ?? []).includes(key));

        expect(optionalInCode.sort()).toEqual(optionalInSpec.sort());
      });

      it("should offer the same enum members as the spec", () => {
        for (const [property, definition] of Object.entries(specSchema.properties ?? {})) {
          const expected = definition.enum ?? enumFromRef(definition.$ref);
          if (!expected) continue;

          const actual = enumMembers(schema.shape[property] as z.ZodType);
          expect(actual, `${name}.${property}`).toEqual([...expected].sort());
        }
      });
    });
  }

  it("should agree with the spec on the reference format", () => {
    expect(spec.components.schemas.SubmittedApplication.properties?.reference.pattern).toBe(REFERENCE_PATTERN.source);
  });

  it("should not describe a fee amount or fee code as a constant", () => {
    // Fee resolution belongs to the API. A default, example or enum here would be a fee amount
    // living in this repo, which the plan forbids.
    for (const [property, definition] of Object.entries(spec.components.schemas.Fee.properties ?? {})) {
      expect(Object.keys(definition), property).not.toContain("default");
      expect(Object.keys(definition), property).not.toContain("example");
      expect(Object.keys(definition), property).not.toContain("enum");
    }
  });
});

/** Members of a shared enum schema the spec reaches by `$ref`, or undefined if it is not one. */
function enumFromRef(ref: string | undefined): readonly string[] | undefined {
  const name = ref?.replace("#/components/schemas/", "");
  if (!name) return undefined;

  return spec.components.schemas[name]?.enum;
}

/** The members of a zod enum, whether or not it is wrapped in `.nullable()`. */
function enumMembers(schema: z.ZodType): string[] {
  const unwrapped = "unwrap" in schema && typeof schema.unwrap === "function" ? (schema.unwrap() as z.ZodType) : schema;
  const options = (unwrapped as unknown as { options?: string[] }).options;

  return [...(options ?? [])].sort();
}

interface OpenApiSpec {
  servers: { url: string }[];
  security: Record<string, string[]>[];
  paths: Record<string, Record<string, unknown>>;
  components: {
    securitySchemes: Record<string, { type: string; in?: string; name?: string }>;
    schemas: Record<string, OpenApiSchema>;
  };
}

interface OpenApiSchema {
  required?: string[];
  enum?: string[];
  properties?: Record<string, { enum?: string[]; pattern?: string; $ref?: string }>;
}
