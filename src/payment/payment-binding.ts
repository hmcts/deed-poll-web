/**
 * The one thing that has to outlive the session: which application is being paid for.
 *
 * The session idles out after 24 minutes (`src/security/session.ts`). A GOV.UK Pay payment session lasts
 * **90** (`apps/payment/docs/explanation/govuk-pay-integration.md:88`), and an abandoned payment can sit
 * unresolved for **30 more** while F&P's `status-payment-job` catches up on its half-hourly schedule.
 * So an applicant who pauses on the card page can come back to a journey that has forgotten which
 * application they were paying for — and, being anonymous, cannot be told. Without this they would start
 * a new application and be charged a second time, legitimately: Fees & Pay's duplicate-payment protection
 * is keyed on the Service Request, so it cannot see a second application at all.
 *
 * **Why a cookie rather than a longer session.** See plan decision 6 for the full reasoning. In short:
 * the 24 minutes is a parity decision from the captured service, and the session holds the applicant's
 * name, address and date of birth — a two-and-a-half-hour session would leave all of it retrievable in a
 * shared browser to buy a binding that needs one opaque id.
 *
 * **What makes it narrow, which is the point.** The cookie carries only the application id, and a resume
 * restores only `applicationId` and `reference`. **Never the answers.** A cookie that rehydrated the
 * journey would re-expose precisely the data the idle timeout exists to expire, and nothing needs them: a
 * submitted application is finished with its answers, and `/confirmation` already renders without them.
 * The id is also weak on its own — every API operation requires an S2S token, so this is not a route into
 * anybody's data.
 */

import { createHmac, timingSafeEqual } from "node:crypto";
import { type ApiConfig, submitApplication } from "@hmcts/deed-poll-api-client";
import type { JourneyState } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { apiConfig } from "../api/deed-poll-api.js";
import { PAYMENT_RETURN_PATH } from "./payment-paths.js";

/**
 * Not `connect.sid`-adjacent, and declared in the cookie manifest in `assets/js/index.ts` as essential —
 * an undeclared cookie is a compliance problem regardless of what it holds.
 */
const COOKIE_NAME = "deed_poll_payment_binding";

/**
 * 2h30: the 90-minute GOV.UK Pay window, the 30-minute callback job behind it, and 30 minutes of margin
 * for an applicant who is slow rather than absent.
 */
const LIFETIME_MS = 150 * 60 * 1_000;

/**
 * Separates this key from the one signing the session cookie.
 *
 * Derived rather than reused: one key signing two unrelated things means a weakness in either is a
 * weakness in both, and it costs a single HMAC to keep them apart.
 */
const KEY_INFO = "deed-poll-web/payment-binding/v1";

/** The `config` default, matching `session.ts`'s published-secret list. Refused in production there. */
const DEVELOPMENT_SECRET = "session-secret";

/** Remember which application this payment is for, for longer than the session will last. */
export function setPaymentBinding(res: Response, applicationId: string): void {
  const expiresAt = Date.now() + LIFETIME_MS;

  res.cookie(COOKIE_NAME, sign({ id: applicationId, exp: expiresAt }), {
    httpOnly: true,
    // Lax, not Strict: the applicant returns from the card page by a top-level GET from another site,
    // which Strict would refuse to send the cookie on — the one navigation it exists for.
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    // Scoped, so the browser sends it on the return path and nowhere else. The narrowness is not only a
    // rule this code follows; it is also what the browser is told.
    path: PAYMENT_RETURN_PATH,
    maxAge: LIFETIME_MS
  });
}

/**
 * The application this browser was paying for, if it still holds a valid binding.
 *
 * The expiry is signed into the payload and checked here rather than left to the cookie's `maxAge`,
 * because `maxAge` is the browser's to honour and a retained cookie would otherwise be accepted
 * indefinitely.
 */
export function readPaymentBinding(req: Request): string | null {
  const cookie = req.cookies?.[COOKIE_NAME];
  if (typeof cookie !== "string" || cookie === "") return null;

  const [payload, signature] = cookie.split(".");
  if (payload === undefined || signature === undefined) return null;
  if (!isOurSignature(payload, signature)) return null;

  let claims: unknown;
  try {
    claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return null;
  }

  const { id, exp } = claims as { id?: unknown; exp?: unknown };
  if (typeof id !== "string" || id === "" || typeof exp !== "number") return null;

  return Date.now() < exp ? id : null;
}

/** Spend the binding. Called once the outcome is one nothing further can change. */
export function clearPaymentBinding(res: Response): void {
  // The path has to match the one it was set with, or the browser clears nothing and keeps sending it.
  res.clearCookie(COOKIE_NAME, { path: PAYMENT_RETURN_PATH, httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" });
}

/**
 * Put the bound application back on the journey, and nothing else.
 *
 * Only `applicationId` and `reference`, which is what `isSubmitted` needs and what the payment leg reads.
 * The answers stay gone on purpose — see the note at the head of this file.
 *
 * Answers false when the API cannot confirm the application, including when it has no reference yet: an
 * application that was never successfully submitted has nothing to pay for, and inventing a binding for
 * it would route the applicant to a confirmation for an application that does not exist.
 */
export async function restoreBoundApplication(
  state: JourneyState,
  applicationId: string,
  accessToken: string | undefined,
  config: ApiConfig = apiConfig()
): Promise<boolean> {
  if (!accessToken) return false;

  // The submit replay is the citizen's read of a reference, owner-scoped by the bearer.
  const result = await submitApplication(applicationId, accessToken, config);
  if (!result.ok) return false;

  state.applicationId = applicationId;
  state.reference = result.data.reference;

  return true;
}

function sign(claims: BindingClaims): string {
  const payload = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");

  return `${payload}.${hmac(payload)}`;
}

function isOurSignature(payload: string, signature: string): boolean {
  const expected = Buffer.from(hmac(payload), "utf8");
  const offered = Buffer.from(signature, "utf8");

  // Length-checked first: `timingSafeEqual` throws on a length mismatch rather than answering false.
  return expected.length === offered.length && timingSafeEqual(expected, offered);
}

function hmac(payload: string): string {
  return createHmac("sha256", bindingKey()).update(payload).digest("base64url");
}

/**
 * Read lazily, per call, for the reason `src/api/deed-poll-api.ts` gives: `config` resolves its files at
 * import time, and `app.ts` imports it only after the cluster's secrets have been mounted into the
 * environment. A module-level read here would run first and get the development default in production.
 */
function bindingKey(): Buffer {
  const secret = process.env.SESSION_SECRET?.trim() || DEVELOPMENT_SECRET;

  return createHmac("sha256", secret).update(KEY_INFO).digest();
}

interface BindingClaims {
  /** The unguessable application id, and deliberately the only thing carried. */
  id: string;
  /** Epoch milliseconds. Checked on read, so a browser keeping the cookie gains nothing. */
  exp: number;
}
