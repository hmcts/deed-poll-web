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
const HTTP_METHODS = ["get", "put", "post", "delete", "options", "head", "patch", "trace"];
const FORBIDDEN_REF = "#/components/responses/Forbidden";

/**
 * Operations the adapter implements, as `METHOD path`.
 *
 * Compared with the spec's paths in both directions: an endpoint added to the contract with no
 * adapter function, or a call the adapter makes that the contract does not describe, both fail.
 */
const IMPLEMENTED_OPERATIONS = [
  "GET /citizen/applications",
  "POST /citizen/applications",
  "GET /citizen/applications/{id}",
  "PATCH /citizen/applications/{id}",
  "DELETE /citizen/applications/{id}",
  "POST /citizen/applications/{id}/payment",
  "GET /citizen/applications/{id}/payment",
  "POST /citizen/applications/{id}/submit",
  "POST /citizen/applications/{id}/documents",
  "GET /citizen/applications/{id}/documents",
  "DELETE /citizen/applications/{id}/documents/{documentId}"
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
    expect(spec.components.securitySchemes.CitizenAuthorization).toMatchObject({ type: "http", scheme: "bearer" });
    for (const [route, item] of Object.entries(spec.paths)) {
      // No path or operation may silently override the common server/authentication contract.
      expect(item).not.toHaveProperty("servers");
      for (const method of ["get", "put", "post", "delete", "options", "head", "patch", "trace"]) {
        if (item[method] === undefined) continue;
        expect(item[method]).not.toHaveProperty("servers");
        // Only a citizen operation may restate security, and only to ADD the citizen's bearer.
        if (route.startsWith("/citizen/")) {
          expect((item[method] as OpenApiOperation).security).toEqual([{ ServiceAuthorization: [], CitizenAuthorization: [] }]);
        } else {
          expect(item[method]).not.toHaveProperty("security");
        }
      }
    }
  });

  describe("a calling service the API refuses", () => {
    const secured = httpOperations().filter(({ operation }) => isSecured(operation.security ?? spec.security));

    it("should find every operation the adapter calls, all of them secured", () => {
      // Guards the loop below: an empty or partial enumeration would pass it vacuously.
      expect(secured.map(({ name }) => name).sort()).toEqual([...IMPLEMENTED_OPERATIONS].sort());
    });

    for (const { name, operation } of secured) {
      it(`should document 403 on ${name} by reference to the shared Forbidden response`, () => {
        expect(operation.responses?.["403"]).toEqual({ $ref: FORBIDDEN_REF });
      });
    }

    it("should describe Forbidden as a refused service, with no body the producer does not send", () => {
      const forbidden = resolveResponse(FORBIDDEN_REF);

      expect(forbidden?.description).toMatch(/calling service/i);
      expect(forbidden?.description).toMatch(/not permitted/i);
      // Description-only by evidence: deed-poll-api's S2S ServiceAuthFilter sets 403 and writes no body
      // (docs/plans/completed/20261020-openapi-service-forbidden-response.md, Task 1). Declaring `content` would
      // promise a body nobody agreed.
      expect(forbidden).not.toHaveProperty("content");
    });
  });

  describe("the citizen operations", () => {
    const citizen = httpOperations().filter(({ name }) => name.includes(" /citizen/"));

    it("should include the five draft operations, payment's two, submit and the three document operations", () => {
      expect(citizen).toHaveLength(11);
    });

    for (const { name, operation } of citizen) {
      it(`should document 401 on ${name}`, () => {
        expect(operation.responses).toHaveProperty("401");
      });
    }

    it("should restate the 400, 404, 409 and 413 responses the published spec omits", () => {
      const codes = (operationName: string) => Object.keys(citizen.find(({ name }) => name === operationName)?.operation.responses ?? {});

      expect(codes("PATCH /citizen/applications/{id}")).toEqual(expect.arrayContaining(["400", "404", "409", "413"]));
      expect(codes("POST /citizen/applications")).toEqual(expect.arrayContaining(["400", "409", "413"]));
      expect(codes("GET /citizen/applications/{id}")).toContain("404");
      expect(codes("DELETE /citizen/applications/{id}")).toEqual(expect.arrayContaining(["204", "404", "409"]));
      expect(codes("GET /citizen/applications")).toEqual(expect.arrayContaining(["200", "400"]));
    });

    it("should document every refusal of a file the upload pages map to copy", () => {
      const codes = (operationName: string) => Object.keys(citizen.find(({ name }) => name === operationName)?.operation.responses ?? {});

      expect(codes("POST /citizen/applications/{id}/documents")).toEqual(expect.arrayContaining(["200", "201", "400", "404", "409", "503"]));
      expect(codes("GET /citizen/applications/{id}/documents")).toEqual(expect.arrayContaining(["200", "404", "503"]));
      expect(codes("DELETE /citizen/applications/{id}/documents/{documentId}")).toEqual(expect.arrayContaining(["204", "404", "503"]));
    });

    it("should require an Idempotency-Key header on the upload, and a field and a file in its body", () => {
      const upload = citizen.find(({ name }) => name === "POST /citizen/applications/{id}/documents")?.operation;
      const parameters = (upload?.parameters ?? []).map((parameter) => resolveParameter(parameter as { $ref: string }));
      const body = upload?.requestBody?.content["multipart/form-data"].schema;

      expect(parameters).toContainEqual(expect.objectContaining({ name: "Idempotency-Key", in: "header", required: true }));
      expect(body?.required).toEqual(["field", "file"]);
      expect(body?.properties.field.enum).toEqual([
        "ajuploadsupporting_multiupload_1",
        "consentlettertolodgeonbehalfofanadult_multiupload_1",
        "minorsconsentletter_multiupload_1",
        "courtconsiderationdocuments_multiupload_1"
      ]);
    });

    it("should offer the list's include parameter with submitted as its only value", () => {
      const list = citizen.find(({ name }) => name === "GET /citizen/applications")?.operation;

      expect(list?.parameters).toEqual([
        expect.objectContaining({ name: "include", in: "query", required: false, schema: { type: "string", enum: ["submitted"] } })
      ]);
    });

    it("should document the payment and submit answers the journey branches on", () => {
      const codes = (operationName: string) => Object.keys(citizen.find(({ name }) => name === operationName)?.operation.responses ?? {});

      expect(codes("POST /citizen/applications/{id}/payment")).toEqual(expect.arrayContaining(["200", "201", "400", "404", "503"]));
      expect(codes("GET /citizen/applications/{id}/payment")).toEqual(expect.arrayContaining(["200", "404", "503"]));
      expect(codes("POST /citizen/applications/{id}/submit")).toEqual(expect.arrayContaining(["200", "201", "400", "402", "404", "409", "503"]));
    });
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
    expect(spec.components.schemas.SubmitApplicationResponse.properties?.reference.pattern).toBe(REFERENCE_PATTERN.source);
  });

  it("should not describe a fee amount as a constant", () => {
    // The fee belongs to the API. A default, example or enum here would be a fee amount living in this
    // repo, which the plan forbids.
    const amount = spec.components.schemas.PaymentResponse.properties?.amountPence ?? {};

    expect(Object.keys(amount)).not.toContain("default");
    expect(Object.keys(amount)).not.toContain("example");
    expect(Object.keys(amount)).not.toContain("enum");
  });
});

/** Every HTTP operation in the spec, skipping path-item keys such as `parameters` that are not methods. */
function httpOperations(): { name: string; operation: OpenApiOperation }[] {
  return Object.entries(spec.paths).flatMap(([route, item]) =>
    HTTP_METHODS.filter((method) => item[method] !== undefined).map((method) => ({
      name: `${method.toUpperCase()} ${route}`,
      operation: item[method] as OpenApiOperation
    }))
  );
}

/** Whether a security requirement demands a credential. An empty requirement object admits anonymous callers. */
function isSecured(security: Record<string, string[]>[]): boolean {
  return security.length > 0 && security.every((requirement) => Object.keys(requirement).length > 0);
}

/** A `#/components/responses/…` reference resolved against the spec, or undefined if it dangles. */
function resolveResponse(ref: string): OpenApiResponse | undefined {
  const name = ref.replace("#/components/responses/", "");

  return spec.components.responses[name];
}

/** A `#/components/parameters/…` reference resolved against the spec. */
function resolveParameter(parameter: { $ref: string }): unknown {
  return spec.components.parameters[parameter.$ref.replace("#/components/parameters/", "")];
}

/** Members of a shared enum schema the spec reaches by `$ref`, or undefined if it is not one. */
function enumFromRef(ref: string | undefined): readonly string[] | undefined {
  const name = ref?.replace("#/components/schemas/", "");
  if (!name) return undefined;

  return spec.components.schemas[name]?.enum;
}

/**
 * The members of a zod enum, however many `.nullable()`/`.optional()` wrappers it has. A union contributes the members
 * of the enums among its options, which is how an open enum (`z.union([z.enum(KNOWN), z.string()])`) is still pinned.
 */
function enumMembers(schema: z.ZodType): string[] {
  let unwrapped = schema;
  while ("unwrap" in unwrapped && typeof unwrapped.unwrap === "function") unwrapped = unwrapped.unwrap() as z.ZodType;
  const options = (unwrapped as unknown as { options?: readonly (string | z.ZodType)[] }).options ?? [];
  const members = options.flatMap((option) => (typeof option === "string" ? [option] : enumMembers(option)));

  return [...members].sort();
}

interface OpenApiSpec {
  servers: { url: string }[];
  security: Record<string, string[]>[];
  paths: Record<string, Record<string, unknown>>;
  components: {
    securitySchemes: Record<string, { type: string; in?: string; name?: string; scheme?: string }>;
    responses: Record<string, OpenApiResponse>;
    parameters: Record<string, unknown>;
    schemas: Record<string, OpenApiSchema>;
  };
}

interface OpenApiOperation {
  security?: Record<string, string[]>[];
  parameters?: unknown[];
  requestBody?: { content: Record<string, { schema: { required?: string[]; properties: Record<string, { enum?: string[] }> } }> };
  responses?: Record<string, unknown>;
}

interface OpenApiResponse {
  description: string;
  content?: unknown;
}

interface OpenApiSchema {
  required?: string[];
  enum?: string[];
  properties?: Record<string, { enum?: string[]; pattern?: string; $ref?: string }>;
}
