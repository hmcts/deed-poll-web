import { type ApiErrorKind, type PaymentState, paymentStatus } from "@hmcts/deed-poll-api-client";
import type { JourneyState } from "@hmcts/deed-poll-journey";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_PAYMENT_CHECKS, paymentOutcome, recordPaymentCheck, resetPaymentChecks } from "./payment-status.js";

vi.mock("@hmcts/deed-poll-api-client", () => ({
  paymentStatus: vi.fn()
}));

const CONFIG = { baseUrl: "http://deed-poll-api.test", timeoutMs: 500 };
const TOKEN = "citizen-token";

describe("paymentOutcome", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should report paid only when the API says the payment succeeded", async () => {
    givenStatus("success");

    expect(await paymentOutcome(submitted(), TOKEN, CONFIG)).toBe("paid");
  });

  it.each<PaymentState>(["failed", "cancelled", "error"])("should report not-paid when the payment ended as %s", async (status) => {
    givenStatus(status);

    expect(await paymentOutcome(submitted(), TOKEN, CONFIG)).toBe("not-paid");
  });

  it.each<PaymentState>(["created", "started", "submitted", "capturable", "unknown"])("should keep checking while the payment is %s", async (status) => {
    givenStatus(status);

    expect(await paymentOutcome(submitted(), TOKEN, CONFIG)).toBe("checking");
  });

  it("should treat a status it does not map as unresolved, so a pod older than the API cannot show a terminal answer", async () => {
    // Unreachable through the adapter — `PaymentResponse.state` is a `z.enum`, so an unknown status is
    // rejected as `invalid-response` first. The cast reaches the exhaustiveness guard directly, which is
    // what a deployed pod would hit if the backend added a state and this service had not been redeployed.
    // The guard's real job is to fail `tsc`; this pins the runtime half as fail-safe rather than terminal.
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    givenStatus("refunded" as PaymentState);

    const outcome = await paymentOutcome(submitted(), TOKEN, CONFIG);

    expect(outcome).toBe("checking");
    expect(consoleError).toHaveBeenCalledWith(expect.stringContaining("refunded"));
    consoleError.mockRestore();
  });

  it("should report a draft with no payment yet as no-payment, so the citizen goes back to check their answers", async () => {
    givenStatus("not_started");

    expect(await paymentOutcome(submitted(), TOKEN, CONFIG)).toBe("no-payment");
  });

  it("should treat a draft the API does not show this citizen as no application, never as not paid", async () => {
    vi.mocked(paymentStatus).mockResolvedValue({ ok: false, error: { kind: "not-found", message: "no draft" } });

    expect(await paymentOutcome(submitted(), TOKEN, CONFIG)).toBe("no-application");
  });

  it("should ask about the draft's payment before anything is submitted, because payment comes first", async () => {
    givenStatus("success");

    expect(await paymentOutcome({ answers: {}, visited: [], applicationId: "app-1" }, TOKEN, CONFIG)).toBe("paid");
    expect(paymentStatus).toHaveBeenCalledWith("app-1", TOKEN, CONFIG);
  });

  it.each<ApiErrorKind>(["unavailable", "timeout", "invalid-response", "unknown", "validation", "conflict"])(
    "should keep checking rather than guess when the API answers %s",
    async (kind) => {
      // Guessing either way is a defect: "paid" shows a confirmation for a payment that may yet fail,
      // and "not paid" invites a second payment for one that succeeded.
      vi.mocked(paymentStatus).mockResolvedValue({ ok: false, error: { kind, message: "no answer" } });

      expect(await paymentOutcome(submitted(), TOKEN, CONFIG)).toBe("checking");
    }
  );

  it("should keep checking without asking when there is no signed-in citizen", async () => {
    expect(await paymentOutcome(submitted(), undefined, CONFIG)).toBe("checking");
    expect(paymentStatus).not.toHaveBeenCalled();
  });

  it("should not ask about a payment when the session holds no draft", async () => {
    expect(await paymentOutcome({ answers: {}, visited: [] }, TOKEN, CONFIG)).toBe("no-application");
    expect(paymentStatus).not.toHaveBeenCalled();
  });

  it("should never record the payment's status on the journey, so a stale answer cannot be shown", async () => {
    givenStatus("success");
    const state = submitted();

    await paymentOutcome(state, TOKEN, CONFIG);

    expect(state).toEqual(submitted());
  });

  it("should ask the API again on every request rather than answering from a first reply", async () => {
    givenStatus("started");
    const state = submitted();
    await paymentOutcome(state, TOKEN, CONFIG);

    givenStatus("success");
    expect(await paymentOutcome(state, TOKEN, CONFIG)).toBe("paid");
    expect(paymentStatus).toHaveBeenCalledTimes(2);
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

function givenStatus(state: PaymentState): void {
  vi.mocked(paymentStatus).mockResolvedValue({ ok: true, data: { state, nextUrl: null, amountPence: 4200 } });
}

/** A journey holding a draft id. */
function submitted(): JourneyState {
  return { answers: {}, visited: [], applicationId: "app-1" };
}
