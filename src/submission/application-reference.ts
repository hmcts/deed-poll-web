/**
 * The reference to print on the confirmation, taken from the session or, failing that, from the API.
 *
 * `submitJourney` stores the reference on the journey as it submits, so the session normally has it and
 * no call is made. The gap it does not cover is a submit whose RESPONSE was lost — a timeout after the
 * API had already committed. That leaves an application id on the session with no reference, and the
 * applicant can still be sent to the card page and pay, arriving at a confirmation with nothing to show.
 *
 * The API is the record, so the answer is to ask it rather than to invent a placeholder or to re-submit
 * (which would allocate a second reference for one application). `reference` is nullable on the wire:
 * a draft that has not been submitted genuinely has none, which is why this returns `string | null`
 * rather than pretending the call always yields one.
 */
import { type ApiConfig, getApplication } from "@hmcts/deed-poll-api-client";
import type { JourneyState } from "@hmcts/deed-poll-journey";
import { apiConfig } from "../api/deed-poll-api.js";

export async function applicationReference(state: JourneyState, config: ApiConfig = apiConfig()): Promise<string | null> {
  if (state.reference) return state.reference;
  if (!state.applicationId) return null;

  const result = await getApplication(state.applicationId, config);
  if (!result.ok || !result.data.reference) return null;

  // Recorded on the journey so a reload does not ask again. Safe to cache in a way payment status is
  // not: a reference is allocated once and never changes, where a payment's status does.
  state.reference = result.data.reference;
  return result.data.reference;
}
