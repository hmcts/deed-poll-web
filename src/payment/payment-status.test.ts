import { type ApiErrorKind, getPaymentStatus, type PaymentStatusValue } from "@hmcts/deed-poll-api-client";
import type { JourneyState } from "@hmcts/deed-poll-journey";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_PAYMENT_CHECKS, paymentOutcome, recordPaymentCheck, resetPaymentChecks } from "./payment-status.js";

vi.mock("@hmcts/deed-poll-api-client", () => ({
  getPaymentStatus: vi.fn()
}));

const CONFIG = { baseUrl: "http://deed-poll-api.test", timeoutMs: 500 };

describe("paymentOutcome", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should report paid only when the API says the payment succeeded", async () => {
    givenStatus("success");

    expect(await paymentOutcome(submitted(), CONFIG)).toBe("paid");
  });

  it.each<PaymentStatusValue>(["failed", "cancelled", "error"])("should report not-paid when the payment ended as %s", async (status) => {
    givenStatus(status);

    expect(await paymentOutcome(submitted(), CONFIG)).toBe("not-paid");
  });

  it.each<PaymentStatusValue>(["created", "pending"])("should keep checking while the payment is %s", async (status) => {
    givenStatus(status);

    expect(await paymentOutcome(submitted(), CONFIG)).toBe("checking");
  });

  it("should treat a status it does not map as unresolved, so a pod older than the API cannot show a terminal answer", async () => {
    // Unreachable through the adapter — `paymentStatusValueSchema` is a `z.enum`, so an unknown status is
    // rejected as `invalid-response` first. The cast reaches the exhaustiveness guard directly, which is
    // what a deployed pod would hit if the backend added a state and this service had not been redeployed.
    // The guard's real job is to fail `tsc`; this pins the runtime half as fail-safe rather than terminal.
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    givenStatus("refunded" as PaymentStatusValue);

    const outcome = await paymentOutcome(submitted(), CONFIG);

    expect(outcome).toBe("checking");
    expect(consoleError).toHaveBeenCalledWith(expect.stringContaining("refunded"));
    consoleError.mockRestore();
  });

  it("should treat an application with no payment as not paid, which is the abandoned card page", async () => {
    vi.mocked(getPaymentStatus).mockResolvedValue({ ok: false, error: { kind: "not-found", message: "no payment" } });

    expect(await paymentOutcome(submitted(), CONFIG)).toBe("not-paid");
  });

  it.each<ApiErrorKind>(["unavailable", "timeout", "invalid-response", "unknown", "validation", "conflict"])(
    "should keep checking rather than guess when the API answers %s",
    async (kind) => {
      // Guessing either way is a defect: "paid" shows a confirmation for a payment that may yet fail,
      // and "not paid" invites a second payment for one that succeeded.
      vi.mocked(getPaymentStatus).mockResolvedValue({ ok: false, error: { kind, message: "no answer" } });

      expect(await paymentOutcome(submitted(), CONFIG)).toBe("checking");
    }
  );

  it("should not ask about a payment when nothing has been submitted from this session", async () => {
    expect(await paymentOutcome({ answers: {}, visited: [] }, CONFIG)).toBe("no-application");
    expect(getPaymentStatus).not.toHaveBeenCalled();
  });

  it("should never record the payment's status on the journey, so a stale answer cannot be shown", async () => {
    givenStatus("success");
    const state = submitted();

    await paymentOutcome(state, CONFIG);

    expect(state).toEqual(submitted());
  });

  it("should ask the API again on every request rather than answering from a first reply", async () => {
    givenStatus("pending");
    const state = submitted();
    await paymentOutcome(state, CONFIG);

    givenStatus("success");
    expect(await paymentOutcome(state, CONFIG)).toBe("paid");
    expect(getPaymentStatus).toHaveBeenCalledTimes(2);
  });
});

describe("recordPaymentCheck", () => {
  it("should keep checking until the allowance is used up, then stop", () => {
    const state = submitted();

    const answers = Array.from({ length: MAX_PAYMENT_CHECKS }, () => recordPaymentCheck(state));

    expect(answers.filter((keepChecking) => keepChecking)).toHaveLength(MAX_PAYMENT_CHECKS - 1);
    expect(answers.at(-1)).toBe(false);
    expect(recordPaymentCheck(state)).toBe(false);
  });

  it("should give a fresh payment attempt the whole allowance back", () => {
    const state = submitted();
    for (let check = 0; check < MAX_PAYMENT_CHECKS; check++) recordPaymentCheck(state);

    resetPaymentChecks(state);

    expect(recordPaymentCheck(state)).toBe(true);
  });
});

function givenStatus(status: PaymentStatusValue): void {
  vi.mocked(getPaymentStatus).mockResolvedValue({
    ok: true,
    data: { paymentReference: "RC-1", status, amountPence: 4200, paidAt: status === "success" ? "2026-09-05T10:00:00Z" : null }
  });
}

/** A journey whose application has been created and submitted at the API. */
function submitted(): JourneyState {
  return { answers: {}, visited: [], applicationId: "app-1", reference: "KBDP2026-000123" };
}
