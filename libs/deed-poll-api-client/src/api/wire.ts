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
 * Keys are snake_case because that is what goes over the wire. Nothing outside this module sees
 * them — `client.ts` maps to camelCase before returning, per the repo naming rules.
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
  code: z.enum(["STALE_REVISION", "TOO_MANY_DRAFTS"])
});

const applicationSchema = z.object({
  id: z.string(),
  status: z.enum(["draft", "submitted", "paid"]),
  answers: z.record(z.string(), answerValueSchema),
  citizenship: citizenshipSchema.nullable(),
  reference: z.string().nullable(),
  created_at: z.string()
});

const submittedApplicationSchema = z.object({
  id: z.string(),
  reference: z.string().regex(REFERENCE_PATTERN),
  status: z.enum(["submitted"]),
  submitted_at: z.string()
});

const feeSchema = z.object({
  code: z.string(),
  version: z.string(),
  amount_pence: z.number().int(),
  description: z.string()
});

const paymentRequestSchema = z.object({
  return_url: z.string()
});

const paymentStatusValueSchema = z.enum(["created", "pending", "success", "failed", "cancelled", "error"]);

const createdPaymentSchema = z.object({
  payment_reference: z.string(),
  next_url: z.string(),
  status: paymentStatusValueSchema
});

const paymentStatusSchema = z.object({
  payment_reference: z.string(),
  status: paymentStatusValueSchema,
  amount_pence: z.number().int(),
  paid_at: z.string().nullable()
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
  Application: applicationSchema,
  SubmittedApplication: submittedApplicationSchema,
  Fee: feeSchema,
  PaymentRequest: paymentRequestSchema,
  CreatedPayment: createdPaymentSchema,
  PaymentStatus: paymentStatusSchema,
  Document: documentSchema,
  Problem: problemSchema,
  ValidationProblem: validationProblemSchema
} as const;

/**
 * Names the spec declares as a shared enum or union rather than as an object schema (`AnswerValue` is the union).
 *
 * `status` on the payment schemas is `$ref: PaymentStatusValue` rather than an inline `enum`, so such a
 * name has no entry in `WIRE_SCHEMAS` — there is no object shape to compare. Listed here so the drift
 * test's "the spec and the code describe the same schemas" check accounts for it explicitly rather than
 * being loosened to ignore whatever it cannot find. The MEMBERS are still compared: every property that
 * `$ref`s this name is checked against the spec's own enum list.
 */
export const WIRE_ENUM_SCHEMAS: readonly string[] = ["PaymentStatusValue", "AnswerValue"];

export type WireCitizenship = z.infer<typeof citizenshipSchema>;
export type WireDraft = z.infer<typeof draftSchema>;
export type WireDraftSummary = z.infer<typeof draftSummarySchema>;
export type WireCreateDraftRequest = z.infer<typeof createDraftRequestSchema>;
export type WireSaveDraftRequest = z.infer<typeof saveDraftRequestSchema>;
export type WireApplication = z.infer<typeof applicationSchema>;
export type WireSubmittedApplication = z.infer<typeof submittedApplicationSchema>;
export type WireFee = z.infer<typeof feeSchema>;
export type WireCreatedPayment = z.infer<typeof createdPaymentSchema>;
export type WirePaymentStatus = z.infer<typeof paymentStatusSchema>;
export type WireDocument = z.infer<typeof documentSchema>;
export type WireValidationProblem = z.infer<typeof validationProblemSchema>;
export type WirePaymentStatusValue = z.infer<typeof paymentStatusValueSchema>;
