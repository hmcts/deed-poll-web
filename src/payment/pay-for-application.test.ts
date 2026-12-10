import { startPayment as startPaymentAtApi } from "@hmcts/deed-poll-api-client";
import type { JourneyState } from "@hmcts/deed-poll-journey";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startPayment } from "./pay-for-application.js";

vi.mock("@hmcts/deed-poll-api-client", () => ({ startPayment: vi.fn() }));

const CONFIG = { baseUrl: "http://deed-poll-api.test", timeoutMs: 500 };
const TOKEN = "citizen-token";
const ENV = { ...process.env };

describe("startPayment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Stated rather than defaulted: the destination is now checked against the approved origins, so a
    // test that did not configure one would be testing the refusal path by accident.
    process.env.PAYMENT_REDIRECT_ORIGINS = "https://card.test";
    vi.mocked(startPaymentAtApi).mockResolvedValue({
      ok: true,
      data: { nextUrl: "https://card.test/pay/RC-1", state: "created", amountPence: 4200 }
    });
  });

  afterEach(() => {
    process.env = { ...ENV };
  });

  it("should hand back the URL the API said to send the browser to", async () => {
    const outcome = await startPayment(submitted(), TOKEN, CONFIG);

    expect(outcome).toEqual({ status: "redirect", nextUrl: "https://card.test/pay/RC-1" });
    expect(startPaymentAtApi).toHaveBeenCalledWith("app-1", TOKEN, CONFIG);
  });

  it("should refuse a destination outside the approved origins instead of redirecting to it", async () => {
    // The API owns the choice of card page; it does not own the power to send an applicant anywhere.
    vi.mocked(startPaymentAtApi).mockResolvedValue({
      ok: true,
      data: { nextUrl: "https://card.test.evil.example/pay/RC-1", state: "created", amountPence: 4200 }
    });

    const outcome = await startPayment(submitted(), TOKEN, CONFIG, silentLogger());

    // `invalid-response` lands on the existing technical-failure copy, which offers a retry and says
    // the application was sent — both true here.
    expect(outcome).toEqual({ status: "failed", error: { kind: "invalid-response", message: expect.stringContaining("approved origins") } });
  });

  it("should refuse a relative destination, which res.redirect would treat as a path on this app", async () => {
    vi.mocked(startPaymentAtApi).mockResolvedValue({
      ok: true,
      data: { nextUrl: "/pay/RC-1", state: "created", amountPence: 4200 }
    });

    const outcome = await startPayment(submitted(), TOKEN, CONFIG, silentLogger());

    expect(outcome.status).toBe("failed");
  });

  it("should log the refused origin and never the URL, because the path carries the payment id", async () => {
    const logger = { error: vi.fn() };
    vi.mocked(startPaymentAtApi).mockResolvedValue({
      ok: true,
      data: { nextUrl: "https://card.test.evil.example/pay/RC-1", state: "created", amountPence: 4200 }
    });

    await startPayment(submitted(), TOKEN, CONFIG, logger);

    const logged = String(logger.error.mock.calls[0]?.[0]);
    expect(logged).toContain("https://card.test.evil.example");
    expect(logged).not.toContain("RC-1");
  });

  it("should not log or refuse anything when the destination is approved", async () => {
    const logger = { error: vi.fn() };

    const outcome = await startPayment(submitted(), TOKEN, CONFIG, logger);

    expect(outcome.status).toBe("redirect");
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("should resolve the payment's status rather than redirecting when the API says it is already paid", async () => {
    // No nextUrl is a payment that already succeeded. Showing a failure there would invite a second payment.
    vi.mocked(startPaymentAtApi).mockResolvedValue({ ok: true, data: { nextUrl: null, state: "success", amountPence: 4200 } });

    const outcome = await startPayment(submitted(), TOKEN, CONFIG);

    expect(outcome).toEqual({ status: "resolve-status" });
  });

  it("should report any other failure as the kind of failure it was", async () => {
    vi.mocked(startPaymentAtApi).mockResolvedValue({ ok: false, error: { kind: "timeout", message: "no answer" } });

    const outcome = await startPayment(submitted(), TOKEN, CONFIG);

    expect(outcome).toEqual({ status: "failed", error: { kind: "timeout", message: "no answer" } });
  });

  it("should not start a payment before an application has been submitted", async () => {
    const outcome = await startPayment({ answers: {}, visited: [] }, TOKEN, CONFIG);

    expect(outcome).toEqual({ status: "not-submitted" });
    expect(startPaymentAtApi).not.toHaveBeenCalled();
  });

  it("should not call the API without a signed-in citizen", async () => {
    const outcome = await startPayment(submitted(), undefined, CONFIG);

    expect(outcome).toMatchObject({ status: "failed", error: { kind: "unauthorized" } });
    expect(startPaymentAtApi).not.toHaveBeenCalled();
  });
});

/** For the refusals whose log line is not itself what is under test. */
function silentLogger() {
  return { error: () => {} };
}

/** A journey whose application has been created and submitted at the API. */
function submitted(): JourneyState {
  return { answers: {}, visited: [], applicationId: "app-1", reference: "KBDP2026-000123" };
}
