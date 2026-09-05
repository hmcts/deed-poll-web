import { describe, expect, it } from "vitest";
import { awaitSubmission, claimSubmission, type SubmissionRecord } from "./submit-once.js";

const RECORD: SubmissionRecord = { applicationId: "app-1", reference: "KBDP2026-000001" };

/**
 * Each test uses its own journey id rather than resetting the module's map between tests. The map is
 * the production object — a reset exported only for tests would be a hole in the encapsulation, and an
 * id per test is both simpler and closer to the truth: two applications never share a latch.
 */
describe("claimSubmission", () => {
  it("should let the first request submit", () => {
    expect(claimSubmission("first").proceed).toBe(true);
  });

  it("should refuse a second request while the first is still running — the double-click", () => {
    claimSubmission("double-click");

    expect(claimSubmission("double-click").proceed).toBe(false);
  });

  it("should give the refused request the winner's result rather than an error", async () => {
    const decision = claimSubmission("racing");
    if (!decision.proceed) throw new Error("expected the first request to win the claim");

    const waiting = awaitSubmission("racing");
    decision.claim.settle(RECORD);

    // The application id as well as the reference, so the loser can write both into its own copy of
    // the session and cannot save a session that has forgotten the submission.
    expect(await waiting).toEqual(RECORD);
  });

  it("should let a genuine retry claim again once a failed submission releases the latch", () => {
    const decision = claimSubmission("retry");
    if (!decision.proceed) throw new Error("expected the first request to win the claim");
    decision.claim.fail();

    expect(claimSubmission("retry").proceed).toBe(true);
  });

  it("should tell a request waiting on a failed submission that it failed", async () => {
    const decision = claimSubmission("failing");
    if (!decision.proceed) throw new Error("expected the first request to win the claim");

    const waiting = awaitSubmission("failing");
    decision.claim.fail();

    expect(await waiting).toBeNull();
  });

  it("should let a second application from the same browser be submitted — a representative's client", () => {
    const first = claimSubmission("client-one");
    if (!first.proceed) throw new Error("expected the first application to win the claim");
    first.claim.settle(RECORD);

    // Keyed on the journey, not the session: latching per browser discarded the second application and
    // showed the applicant the first one's reference.
    expect(claimSubmission("client-two").proceed).toBe(true);
  });

  it("should report nothing for a journey no submission is running for", async () => {
    expect(await awaitSubmission("never-submitted")).toBeNull();
  });
});
