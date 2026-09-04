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
  provenance: z.enum(["derived", "applicant-asserted", "undetermined"])
});

const applicationDraftSchema = z.object({
  answers: z.record(z.string(), answerValueSchema),
  citizenship: citizenshipSchema.nullable()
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
  ApplicationDraft: applicationDraftSchema,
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
 * Schemas whose only property is a `$ref` to a shared enum, and the enum they point at.
 *
 * `status` on the payment schemas is `$ref: PaymentStatusValue` rather than an inline `enum`, so the
 * drift test cannot read its members from the property itself. Naming the indirection here keeps the
 * test honest about it instead of quietly skipping the comparison.
 */
export const WIRE_ENUM_REFS: Record<string, z.ZodEnum<any>> = {
  PaymentStatusValue: paymentStatusValueSchema
};

export type WireCitizenship = z.infer<typeof citizenshipSchema>;
export type WireApplicationDraft = z.infer<typeof applicationDraftSchema>;
export type WireApplication = z.infer<typeof applicationSchema>;
export type WireSubmittedApplication = z.infer<typeof submittedApplicationSchema>;
export type WireFee = z.infer<typeof feeSchema>;
export type WireCreatedPayment = z.infer<typeof createdPaymentSchema>;
export type WirePaymentStatus = z.infer<typeof paymentStatusSchema>;
export type WireDocument = z.infer<typeof documentSchema>;
export type WireValidationProblem = z.infer<typeof validationProblemSchema>;
export type WirePaymentStatusValue = z.infer<typeof paymentStatusValueSchema>;
