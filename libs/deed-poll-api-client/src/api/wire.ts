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

/**
 * The statuses the api publishes for a citizen's application, in the spec's order. `contract.test.ts` pins this list
 * against `openapi.yaml`; `client.ts` reads any other value as no status at all.
 */
export const APPLICATION_STATUSES = [
  "IN_PROGRESS",
  "CONFIRMATION_NEEDED",
  "MORE_INFORMATION_NEEDED",
  "RECEIVED",
  "BEING_CONSIDERED",
  "SIGNATURE_NEEDED",
  "BEING_ENROLLED",
  "ENROLLED",
  "RETURNED"
] as const;

/** How long the step an application waits at the court for usually takes. The api decides both; this app renders them. */
const citizenNextStepSchema = z.object({
  usual_days: z.number().int().min(1),
  longer_than_usual: z.boolean()
});

/**
 * One row of the dashboard. The nullable properties are optional because the api's spec does not require them, so
 * an omitted one reads as null rather than failing the list.
 *
 * `status` is the known members OR any other string: a status the api adds before this app knows its label must
 * show the card without a tag, not take the whole dashboard down as an `invalid-response`.
 */
const applicationSummarySchema = z.object({
  id: z.string(),
  kind: z.enum(["adult", "minor"]).nullable().optional(),
  title: z.string().nullable().optional(),
  status: z.union([z.enum(APPLICATION_STATUSES), z.string()]),
  action: z.enum(["CONTINUE", "NONE"]),
  started_at: z.string().nullable().optional(),
  updated_at: z.string().nullable().optional(),
  expires_at: z.string().nullable().optional(),
  submitted_at: z.string().nullable().optional(),
  reference: z.string().nullable().optional(),
  deletable: z.boolean(),
  paid: z.boolean(),
  /** Absent from an api without phase 4a, which reads as null: no line. */
  next_step: citizenNextStepSchema.nullable().optional()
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
  code: z.enum(["STALE_REVISION", "TOO_MANY_DRAFTS", "PAYMENT_ALREADY_USED", "HOLDS_PAYMENT"])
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

/** One file on a draft, as the upload and the list answer it. The bytes never come back. */
const citizenDocumentSchema = z.object({
  id: z.string(),
  field: z.string(),
  name: z.string(),
  mime_type: z.string(),
  size_bytes: z.number().int()
});

/**
 * The codes the api refuses a file with, in the spec's order. `contract.test.ts` pins this list against `openapi.yaml`.
 */
export const DOCUMENT_ERROR_CODES = [
  "DOCUMENT_TYPE",
  "DOCUMENT_TOO_LARGE",
  "DOCUMENT_CONTENT",
  "DOCUMENT_EMPTY",
  "DOCUMENT_LIMIT_FIELD",
  "DOCUMENT_LIMIT_DRAFT",
  "DOCUMENT_LIMIT_CITIZEN",
  "DOCUMENT_CAPACITY",
  "OPERATION_REUSED",
  "DOCUMENT_UPLOAD_UNAVAILABLE"
] as const;

/** A refused file. Neither property is required: a missing `field` or `Idempotency-Key` is refused with no code. */
const documentErrorSchema = z.object({
  code: z.enum(DOCUMENT_ERROR_CODES).optional(),
  error: z.string().optional()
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
  ApplicationSummary: applicationSummarySchema,
  CitizenNextStep: citizenNextStepSchema,
  CreateDraftRequest: createDraftRequestSchema,
  SaveDraftRequest: saveDraftRequestSchema,
  DraftRefusal: draftRefusalSchema,
  DraftConflict: draftConflictSchema,
  Citizenship: citizenshipSchema,
  PaymentResponse: paymentResponseSchema,
  SubmitApplicationResponse: submitApplicationResponseSchema,
  ApiError: apiErrorSchema,
  CitizenDocument: citizenDocumentSchema,
  DocumentError: documentErrorSchema,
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
export type WireApplicationSummary = z.infer<typeof applicationSummarySchema>;
export type WireCitizenNextStep = z.infer<typeof citizenNextStepSchema>;
export type WireConflictCode = z.infer<typeof draftConflictSchema>["code"];
export type WireCreateDraftRequest = z.infer<typeof createDraftRequestSchema>;
export type WireSaveDraftRequest = z.infer<typeof saveDraftRequestSchema>;
export type WirePaymentResponse = z.infer<typeof paymentResponseSchema>;
export type WirePaymentState = WirePaymentResponse["state"];
export type WireSubmitApplicationResponse = z.infer<typeof submitApplicationResponseSchema>;
export type WireCitizenDocument = z.infer<typeof citizenDocumentSchema>;
export type WireDocumentErrorCode = (typeof DOCUMENT_ERROR_CODES)[number];
export type WireValidationProblem = z.infer<typeof validationProblemSchema>;
