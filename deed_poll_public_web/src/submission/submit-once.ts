/**
 * One application per JOURNEY, however many times Submit is pressed.
 *
 * A double-click on Submit created TWO CASES with two references. Reproduced over HTTP: read the
 * single `_csrf` token the check-answers page renders, then issue two CONCURRENT POSTs carrying
 * that one token — exactly what a browser sends on a double-click. Both returned 302 and the
 * database held `KBDP2026-00016` and `KBDP2026-00017` for the same applicant. Found in
 * adversarial review of Phase 3 (NEW-1).
 *
 * Two things hid it. Sending the POSTs SEQUENTIALLY gives a 403, because the CSRF token rotates
 * on every response — which looks like protection and is not: it only serialises the requests and
 * says nothing about two arriving at once. And nothing between the completeness guard and
 * `prisma.deedPoll.create` was idempotent, so there was no second line of defence.
 *
 * It is a class, not an instance: the same absence affects a POST refresh (the browser's "resend?"
 * prompt) and the failure page's own "Try again" button.
 *
 * ## Per JOURNEY, not per session — and the regression that taught it
 *
 * The first fix latched per SESSION, on `req.sessionID` and a session-wide `submittedReference`.
 * That was wrong in the other direction and worse than the bug it fixed: the second application
 * filed from one browser was silently DISCARDED and the applicant was shown the FIRST
 * application's reference. The submit handler clears the answers, so the journey restarts clean,
 * every page accepts input, check-answers renders the new person's details and Submit returns 302
 * — with nothing written. Found in the Phase 3 re-review (RERUN-1); reproduced by walking two
 * complete journeys in one cookie jar, both confirmations showing `KBDP2026-00036` and only the
 * first applicant in the database.
 *
 * A session is a BROWSER; an application is what has been submitted. `/ajyourself` explicitly
 * offers "I am a legal representative changing a client's name", so a rep filing for two clients
 * from one browser is an ordinary use of the service, not an attack on it. The latch therefore
 * keys on `JourneyState.id` — the identity of the application in front of the applicant — and
 * clearing the answers starts a genuinely new journey with a new id and its own latch.
 *
 * ## Why the latch is NOT in the session
 *
 * The obvious fix — a `submissionInFlight` flag on `req.session` — does not work, and a passing
 * test can be produced for it by accident. express-session loads the session PER REQUEST: the
 * store holds a serialised copy and each request deserialises its own. Two concurrent requests
 * therefore hold two different objects, so the flag one sets is invisible to the other and both
 * proceed. Measured: the concurrent test alternated between one submission and two across runs
 * with a session-held flag, which is the worst possible failure — a guard that passes its own
 * test most of the time.
 *
 * So the in-flight latch lives in this module's map, which both requests genuinely share, keyed by
 * journey id. The COMPLETED record has to outlast the request that set it, so it stays on the
 * session — but as a map from journey id to reference, not as one reference for the whole session.
 *
 * ## What this guarantees, and what it does not
 *
 * Closes the double-click, the POST refresh and retry-after-success, WITHOUT closing the door on a
 * second legitimate application. Atomic because `claimSubmission` awaits nothing between the `has`
 * and the `set` — Node's event loop cannot interleave another request there.
 *
 * It does NOT make submission globally idempotent. This map is per PROCESS: two workers, or a
 * restart mid-flight, would each see an empty map. The durable fix is a `submissionToken` column
 * with a unique index, which D1 puts out of reach because `power_app_nest` owns migrations — so
 * this is a mitigation and the unique index stays on D1's list of what must change before
 * development begins.
 */

/** The submission state this module reads from the session. Everything else is process-local. */
export interface SubmitOnceState {
  /**
   * Display reference per SUBMITTED JOURNEY id, e.g. `{ 'a1b2…': 'KBDP2026-00008' }`.
   *
   * A map rather than a single reference because one session may file several applications, and a
   * single field made the second one invisible (RERUN-1). Outlives the request that set it.
   */
  submittedReferences?: Record<string, string>;
}

/**
 * The in-flight submission per session id.
 *
 * The value resolves to the display reference, or to `''` if the submission failed — so the loser
 * of a race can await the winner's result rather than being turned away. Entries are deleted as
 * soon as they settle, so the map holds only submissions actually running.
 */
const IN_FLIGHT = new Map<string, Promise<string>>();

/** Handle for the request that won the claim, to report what happened to it. */
export interface SubmissionClaim {
  /** Publish the reference to any racing request, and release the latch. */
  settle(reference: string): void;
  /**
   * Release the latch after a FAILED submission, so a genuine retry works.
   *
   * Without this, one database failure would lock the applicant out of their own application for
   * the life of the session — worse than the double-submit being fixed.
   */
  fail(): void;
}

export type SubmitDecision =
  | { proceed: true; claim: SubmissionClaim }
  | { proceed: false; reason: 'already-sent'; reference: string }
  | { proceed: false; reason: 'in-flight' };

/**
 * Claim the right to submit THIS JOURNEY, atomically with respect to the event loop.
 *
 * Registers the claim as it decides — the check and the set are deliberately one step. A
 * `canSubmit()` that only read would reintroduce the race the moment a caller awaited anything
 * between asking and writing.
 *
 * `journeyId` identifies the application, not the browser. Passing a session id here is the
 * RERUN-1 defect: it would refuse a second, genuinely different application and report the first
 * one's reference for it.
 */
export function claimSubmission(
  journeyId: string,
  state: SubmitOnceState,
): SubmitDecision {
  // This journey has already been sent: a refresh, or Try again after a success. Send them to
  // their confirmation rather than creating a second case for the SAME application.
  const sent = state.submittedReferences?.[journeyId];
  if (sent) {
    return { proceed: false, reason: 'already-sent', reference: sent };
  }

  // A submission is running right now — the double-click. The loser must not see an error:
  // nothing has gone wrong for the applicant and the winner is about to produce a reference.
  if (IN_FLIGHT.has(journeyId)) {
    return { proceed: false, reason: 'in-flight' };
  }

  let publish: (reference: string) => void = () => {};
  IN_FLIGHT.set(
    journeyId,
    new Promise<string>((resolve) => {
      publish = resolve;
    }),
  );

  const finish = (reference: string): void => {
    // Resolve before deleting: a waiter holds the promise itself, so removing the map entry
    // cannot strand it.
    publish(reference);
    IN_FLIGHT.delete(journeyId);
  };

  return {
    proceed: true,
    claim: { settle: finish, fail: () => finish('') },
  };
}

/**
 * Record a sent application against its journey id.
 *
 * Here rather than inline in the controller so the shape of `submittedReferences` has one writer,
 * and so the controller cannot reintroduce a single session-wide field by assigning to it.
 */
export function recordSubmission(
  state: SubmitOnceState,
  journeyId: string,
  reference: string,
): void {
  if (!state.submittedReferences) state.submittedReferences = {};
  state.submittedReferences[journeyId] = reference;
}

/**
 * The reference a concurrent submission produced, or `''` if it failed or was never tracked.
 *
 * `''` rather than throwing: the loser has nothing useful to report either way, and the caller
 * falls back to /application-sent, which already handles an absent reference.
 */
export async function awaitSubmission(journeyId: string): Promise<string> {
  return (await IN_FLIGHT.get(journeyId)) ?? '';
}

/** Test-only: drop all claims, so one spec's leaked latch cannot fail the next. */
export function resetSubmissionClaims(): void {
  IN_FLIGHT.clear();
}
