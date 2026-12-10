/**
 * The wire shape of `deed-poll-api`, mirroring `openapi.yaml` property for property.
 *
 * Two reasons these are zod schemas rather than hand-written interfaces:
 *
 *   1. An external API's response is untrusted input like any other. Parsing means a missing
 *      `reference` surfaces as a typed `invalid-response` at the call, not as `undefined` rendered
 *      into a confirmation panel.
 *   2. Types are INFERRED from the schemas, so the parser and the type cannot drift from each other.
 *      `contract.test.ts` then compares the schemas against `openapi.yaml`, which closes the loop:
 *      spec ⇄ schema ⇄ type, with one comparison to maintain instead of three.
 *
 * Keys are what goes over the wire: snake_case on the draft operations, camelCase on payment and submit.
 * Nothing outside this module sees them — `client.ts` maps to the domain types before returning.
 *
 * NOT exported from the package's index: the wire shape is an implementation detail of the adapter,
 * which decision 2 of the plan makes the only module allowed to know the API exists.
 */
import { z } from "zod";

/**
 * `KBDP{year}-{serial}`, asserted here and again in `contract.test.ts` against the spec's `pattern`.
 *
 * Enforced on the way IN rather than assumed: a reference is printed on correspondence and quoted
 * back by applicants, so a malformed one is worth failing on rather than displaying.
 */
export const REFERENCE_PATTERN = /^KBDP\d{4}-\d+$/;

/** A single journey answer: an input, a checkbox group, or a composite's parts. */
const answerValueSchema = z.union([z.string(), z.array(z.string()), z.record(z.string(), z.string())]);

const citizenshipSchema = z.object({
  section: z.string().nullable(),
  provenance: z.enum(["derived", "derived-confirmed", "applicant-asserted", "caseworker-determined", "awaiting-caseworker"])
});

const answersSchema = z.record(z.string(), answerValueSchema);

const draftSchema = z.object({
  id: z.string(),
  answers: answersSchema,
  progress: z.array(z.string()),
  citizenship: citizenshipSchema.nullable(),
  revision: z.number().int(),
  created_at: z.string(),
  updated_at: z.string(),
  expires_at: z.string()
});

const draftSummarySchema = z.object({
  id: z.string(),
  updated_at: z.string(),
  expires_at: z.string()
});

const createDraftRequestSchema = z.object({
  answers: answersSchema.optional(),
  progress: z.array(z.string()).optional(),
  citizenship: citizenshipSchema.nullable().optional()
});

/** A `null` value removes the field: the request's only departure from the response's answer shape. */
const saveDraftRequestSchema = z.object({
  revision: z.number().int(),
  answers: z.record(z.string(), answerValueSchema.nullable()).optional(),
  progress: z.array(z.string()).optional(),
  citizenship: citizenshipSchema.nullable().optional()
});

const draftRefusalSchema = z.object({
  error: z.string(),
  fieldErrors: z.record(z.string(), z.string()).optional()
});

const draftConflictSchema = z.object({
  error: z.string(),
  code: z.enum(["STALE_REVISION", "TOO_MANY_DRAFTS", "PAYMENT_ALREADY_USED"])
});

/** The payment operations' answer. camelCase on the wire, unlike the drafts: the api's own record. */
const paymentResponseSchema = z.object({
  amountPence: z.number().int().nullable().optional(),
  nextUrl: z.string().nullable().optional(),
  state: z.enum(["not_started", "created", "started", "submitted", "capturable", "success", "failed", "cancelled", "error", "unknown"])
});

/**
 * Submit's answer. `reference` is optional because the api's spec says so; `client.ts` refuses a 2xx without
 * one, since a confirmation with no reference is the one thing worse than an error page.
 */
const submitApplicationResponseSchema = z.object({
  reference: z.string().regex(REFERENCE_PATTERN).optional()
});

/** The api's error body on the payment and submit operations. */
const apiErrorSchema = z.object({
  error: z.string().optional(),
  errors: z.array(z.object({ field: z.string().optional(), message: z.string().optional() })).optional()
});

const documentSchema = z.object({
  id: z.string(),
  name: z.string(),
  mime_type: z.string(),
  size: z.number().int()
});

const problemSchema = z.object({
  message: z.string()
});

const validationProblemSchema = z.object({
  errors: z.array(z.object({ field: z.string(), message: z.string() }))
});

/**
 * Every named schema in `openapi.yaml#/components/schemas`, keyed by its spec name.
 *
 * The registry IS the drift test's subject: `contract.test.ts` asserts these keys and the spec's
 * are the same set, so adding a schema to one end without the other fails rather than going
 * unnoticed.
 */
export const WIRE_SCHEMAS = {
  Draft: draftSchema,
  DraftSummary: draftSummarySchema,
  CreateDraftRequest: createDraftRequestSchema,
  SaveDraftRequest: saveDraftRequestSchema,
  DraftRefusal: draftRefusalSchema,
  DraftConflict: draftConflictSchema,
  Citizenship: citizenshipSchema,
  PaymentResponse: paymentResponseSchema,
  SubmitApplicationResponse: submitApplicationResponseSchema,
  ApiError: apiErrorSchema,
  Document: documentSchema,
  Problem: problemSchema,
  ValidationProblem: validationProblemSchema
} as const;

/**
 * Names the spec declares as a union rather than as an object schema, so with no entry in `WIRE_SCHEMAS`: there is
 * no object shape to compare. Listed so the drift test's "the spec and the code describe the same schemas" check
 * accounts for it explicitly rather than being loosened to ignore whatever it cannot find.
 */
export const WIRE_ENUM_SCHEMAS: readonly string[] = ["AnswerValue"];

export type WireCitizenship = z.infer<typeof citizenshipSchema>;
export type WireDraft = z.infer<typeof draftSchema>;
export type WireDraftSummary = z.infer<typeof draftSummarySchema>;
export type WireCreateDraftRequest = z.infer<typeof createDraftRequestSchema>;
export type WireSaveDraftRequest = z.infer<typeof saveDraftRequestSchema>;
export type WirePaymentResponse = z.infer<typeof paymentResponseSchema>;
export type WirePaymentState = WirePaymentResponse["state"];
export type WireSubmitApplicationResponse = z.infer<typeof submitApplicationResponseSchema>;
export type WireDocument = z.infer<typeof documentSchema>;
export type WireValidationProblem = z.infer<typeof validationProblemSchema>;
