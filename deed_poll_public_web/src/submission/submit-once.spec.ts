/**
 * The double-submit guard. See submit-once.ts for both reproductions — NEW-1 (a double-click wrote
 * two cases) and RERUN-1 (the first fix, keyed per session, discarded a second legitimate
 * application) — and for why the latch is keyed by JOURNEY id and not stored on the session.
 */
import {
  awaitSubmission,
  claimSubmission,
  recordSubmission,
  resetSubmissionClaims,
  SubmitOnceState,
} from './submit-once';

/** Distinct ids per test, so a leaked latch shows up as a failure rather than as coupling. */
let next = 0;
function journeyId(): string {
  next += 1;
  return `journey-${next}`;
}

beforeEach(() => {
  resetSubmissionClaims();
});

describe('claimSubmission', () => {
  it('lets the first submission through', () => {
    expect(claimSubmission(journeyId(), {}).proceed).toBe(true);
  });

  it('refuses the SECOND of two claims with no await between them', () => {
    // The double-click, modelled exactly: two requests reach this function before either has
    // finished writing. Node's event loop makes check-then-set atomic only because
    // claimSubmission awaits nothing — this test is what holds that property.
    const id = journeyId();
    const first = claimSubmission(id, {});
    const second = claimSubmission(id, {});
    expect(first.proceed).toBe(true);
    expect(second).toEqual({ proceed: false, reason: 'in-flight' });
  });

  it('does not block a DIFFERENT journey', () => {
    // The latch is per application. Keying it too broadly would serialise the whole service.
    claimSubmission(journeyId(), {});
    expect(claimSubmission(journeyId(), {}).proceed).toBe(true);
  });

  it('refuses a claim once THIS journey has been sent, and names its reference', () => {
    // A POST refresh, or Try again after a success. The applicant gets their existing
    // confirmation rather than a second case.
    const id = journeyId();
    const state: SubmitOnceState = {
      submittedReferences: { [id]: 'KBDP2026-00016' },
    };
    expect(claimSubmission(id, state)).toEqual({
      proceed: false,
      reason: 'already-sent',
      reference: 'KBDP2026-00016',
    });
  });

  it('prefers already-sent over in-flight, because the reference is the useful answer', () => {
    const id = journeyId();
    claimSubmission(id, {});
    expect(
      claimSubmission(id, { submittedReferences: { [id]: 'KBDP2026-00016' } }),
    ).toEqual({
      proceed: false,
      reason: 'already-sent',
      reference: 'KBDP2026-00016',
    });
  });
});

describe('a SECOND application in the same session (RERUN-1)', () => {
  // The regression the first fix introduced, and the reason the latch is keyed per journey. A
  // session-keyed latch refused this claim and reported the FIRST application's reference, so the
  // second applicant's answers were silently discarded behind a page saying they had been sent.
  // /ajyourself offers "I am a legal representative changing a client's name", so two applications
  // from one browser is an ordinary use of the service.

  it('is ALLOWED once a different journey in the same session has been sent', () => {
    const first = journeyId();
    const second = journeyId();
    const state: SubmitOnceState = {
      submittedReferences: { [first]: 'KBDP2026-00016' },
    };
    expect(claimSubmission(second, state).proceed).toBe(true);
  });

  it('is allowed even while the first journey is still IN FLIGHT', () => {
    // Two applicants on one shared machine, or a rep who opened a second tab. Neither should wait
    // on the other, and neither should inherit the other's reference.
    const first = journeyId();
    const second = journeyId();
    claimSubmission(first, {});
    expect(claimSubmission(second, {}).proceed).toBe(true);
  });

  it('keeps each journey reference distinct rather than overwriting one field', () => {
    const first = journeyId();
    const second = journeyId();
    const state: SubmitOnceState = {};
    recordSubmission(state, first, 'KBDP2026-00016');
    recordSubmission(state, second, 'KBDP2026-00017');

    expect(state.submittedReferences).toEqual({
      [first]: 'KBDP2026-00016',
      [second]: 'KBDP2026-00017',
    });
    // And each journey is refused with ITS OWN reference, never the other's.
    expect(claimSubmission(first, state)).toEqual({
      proceed: false,
      reason: 'already-sent',
      reference: 'KBDP2026-00016',
    });
    expect(claimSubmission(second, state)).toEqual({
      proceed: false,
      reason: 'already-sent',
      reference: 'KBDP2026-00017',
    });
  });
});

describe('recordSubmission', () => {
  it('creates the map on first use rather than requiring the caller to initialise it', () => {
    const state: SubmitOnceState = {};
    recordSubmission(state, 'j1', 'KBDP2026-00016');
    expect(state.submittedReferences).toEqual({ j1: 'KBDP2026-00016' });
  });

  it('preserves earlier entries', () => {
    const state: SubmitOnceState = {
      submittedReferences: { j1: 'KBDP2026-00016' },
    };
    recordSubmission(state, 'j2', 'KBDP2026-00017');
    expect(state.submittedReferences).toEqual({
      j1: 'KBDP2026-00016',
      j2: 'KBDP2026-00017',
    });
  });
});

describe('awaitSubmission', () => {
  it("gives a racing request the winner's reference", async () => {
    // What stops the loser of a double-click writing a second case AND stops it being sent back
    // to the start of the journey: it waits for, and reports, the reference already allocated.
    const id = journeyId();
    const decision = claimSubmission(id, {});
    if (!decision.proceed) throw new Error('expected the claim to succeed');

    const waiting = awaitSubmission(id);
    decision.claim.settle('KBDP2026-00016');
    await expect(waiting).resolves.toBe('KBDP2026-00016');
  });

  it('resolves empty when the submission failed, rather than hanging or throwing', async () => {
    // The loser has nothing useful to report either way; '' lets the caller fall back to the
    // confirmation route, which already handles an absent reference.
    const id = journeyId();
    const decision = claimSubmission(id, {});
    if (!decision.proceed) throw new Error('expected the claim to succeed');

    const waiting = awaitSubmission(id);
    decision.claim.fail();
    await expect(waiting).resolves.toBe('');
  });

  it('resolves empty for a journey with nothing in flight', async () => {
    await expect(awaitSubmission(journeyId())).resolves.toBe('');
  });
});

describe('after a submission settles', () => {
  it('lets a genuine retry through once a failure has released the latch', async () => {
    // Without this, one database failure would lock the applicant out of their own application
    // for the life of the session — a worse outcome than the double-submit being fixed.
    const id = journeyId();
    const decision = claimSubmission(id, {});
    if (!decision.proceed) throw new Error('expected the claim to succeed');
    decision.claim.fail();
    expect(claimSubmission(id, {}).proceed).toBe(true);
  });

  it('relies on submittedReferences, not the latch, to block a retry after SUCCESS', async () => {
    // The latch is released on success too — it has to be, or the map would grow forever. What
    // stops a second case for the SAME journey is the recorded reference, which outlives the
    // request.
    const id = journeyId();
    const decision = claimSubmission(id, {});
    if (!decision.proceed) throw new Error('expected the claim to succeed');
    decision.claim.settle('KBDP2026-00016');

    expect(claimSubmission(id, {}).proceed).toBe(true);
    const state: SubmitOnceState = {};
    recordSubmission(state, id, 'KBDP2026-00016');
    expect(claimSubmission(id, state).proceed).toBe(false);
  });
});
