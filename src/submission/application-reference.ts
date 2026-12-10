/**
 * The reference to print on the confirmation, taken from the session or, failing that, from the API.
 *
 * `submitPaidApplication` stores the reference on the journey as it submits, so the session normally has it and
 * no call is made. The gap it does not cover is a submit whose RESPONSE was lost — a timeout after the
 * API had already committed. That leaves an application id on the session with no reference, and the
 * applicant can still be sent to the card page and pay, arriving at a confirmation with nothing to show.
 *
 * The API is the record, so the answer is to ask it rather than to invent a placeholder. Submitting
 * again is how: the api answers a submitted draft with its existing reference and allocates nothing. A
 * draft it will not submit genuinely has none, which is why this returns `string | null`.
 */
import { type ApiConfig, submitApplication } from "@hmcts/deed-poll-api-client";
import type { JourneyState } from "@hmcts/deed-poll-journey";
import { apiConfig } from "../api/deed-poll-api.js";

export async function applicationReference(state: JourneyState, accessToken: string | undefined, config: ApiConfig = apiConfig()): Promise<string | null> {
  if (state.reference) return state.reference;
  if (!state.applicationId || !accessToken) return null;

  // The submit replay: a submitted draft answers its reference again and creates nothing. It is the only
  // citizen read of a reference.
  const result = await submitApplication(state.applicationId, accessToken, config);
  if (!result.ok) return null;

  // Recorded on the journey so a reload does not ask again. Safe to cache in a way payment status is
  // not: a reference is allocated once and never changes, where a payment's status does.
  state.reference = result.data.reference;
  return result.data.reference;
}
