/**
 * One application per journey, however many times Submit is pressed.
 *
 * A double-click on Submit created TWO applications with two references in the prototype. Reproduced
 * over HTTP by issuing two CONCURRENT POSTs carrying the one CSRF token the page rendered — exactly
 * what a browser sends on a double-click. Sending them SEQUENTIALLY hides it, because the token rotates
 * per response; that looks like protection and is not, it only serialises the requests.
 *
 * ## Per JOURNEY, not per session
 *
 * The prototype's first fix latched on the session id, and was worse than the bug: the second
 * application filed from one browser was silently discarded and the applicant was shown the FIRST
 * one's reference. `/ajyourself` offers "I am a legal representative changing a client's name", so a
 * representative filing for two clients from one browser is ordinary use of the service. A session is a
 * BROWSER; the latch belongs to the application, so it keys on the journey's own id.
 *
 * ## Why the latch is not in the session
 *
 * express-session deserialises the session PER REQUEST, so two concurrent requests hold two different
 * objects and a flag one sets is invisible to the other. A session-held guard measurably passed its own
 * test most of the time — the worst kind of guard. So the in-flight latch lives in this module's map,
 * which both requests genuinely share. The COMPLETED half is a reference on the journey state, which is
 * what makes a refresh after success idempotent.
 *
 * ## What this guarantees, and what it does not
 *
 * It closes the double-click, the POST refresh and retry-after-success without closing the door on a
 * second legitimate application. It is atomic because `claimSubmission` awaits nothing between the
 * `has` and the `set` — the event loop cannot interleave another request there.
 *
 * It does NOT make submission globally idempotent: the map is per PROCESS, so two web pods, or a
 * restart mid-flight, each see an empty one. The durable fix belongs at `deed-poll-api`, as an
 * idempotency key on `POST /applications` — recorded in `docs/external-dependencies.md`.
 */

/** Journey id → the submission running for it now. Entries are deleted the moment they settle. */
const IN_FLIGHT = new Map<string, Promise<SubmissionRecord | null>>();

/**
 * Claim the right to submit this journey, atomically with respect to the event loop.
 *
 * Registers the claim as it decides: a `canSubmit()` that only read would reintroduce the race the
 * moment a caller awaited anything between asking and writing.
 */
export function claimSubmission(journeyId: string): SubmitDecision {
  // A submission is running right now — the double-click. The loser must not be shown an error:
  // nothing has gone wrong for the applicant, and the winner is about to produce a reference.
  if (IN_FLIGHT.has(journeyId)) return { proceed: false };

  let publish: (record: SubmissionRecord | null) => void = () => {};
  IN_FLIGHT.set(
    journeyId,
    new Promise<SubmissionRecord | null>((resolve) => {
      publish = resolve;
    })
  );

  const finish = (record: SubmissionRecord | null): void => {
    // Resolve before deleting: a waiter holds the promise itself, so removing the entry cannot strand it.
    publish(record);
    IN_FLIGHT.delete(journeyId);
  };

  return {
    proceed: true,
    claim: {
      settle: (record: SubmissionRecord) => finish(record),
      // Releasing on failure matters as much as latching: without it one API outage would lock the
      // applicant out of their own application for the life of the session.
      fail: () => finish(null)
    }
  };
}

/**
 * What the concurrent submission produced, or null if it failed.
 *
 * Returns the application id as well as the reference so the losing request can write the same values
 * into ITS copy of the session. Both copies then agree, and whichever response saves last cannot
 * overwrite the winner's with a session that has no reference in it.
 */
export async function awaitSubmission(journeyId: string): Promise<SubmissionRecord | null> {
  return (await IN_FLIGHT.get(journeyId)) ?? null;
}

/** Handle for the request that won the claim, to report what happened to it. */
export interface SubmissionClaim {
  /** Publish the result to any racing request, and release the latch. */
  settle(record: SubmissionRecord): void;
  /** Release the latch after a failed submission, so a genuine retry works. */
  fail(): void;
}

/** What a successful submission produced. */
export interface SubmissionRecord {
  applicationId: string;
  reference: string;
}

export type SubmitDecision = { proceed: true; claim: SubmissionClaim } | { proceed: false };
