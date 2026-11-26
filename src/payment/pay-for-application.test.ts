import { createPayment, getFee } from "@hmcts/deed-poll-api-client";
import type { JourneyState } from "@hmcts/deed-poll-journey";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { feeToPay, startPayment } from "./pay-for-application.js";

vi.mock("@hmcts/deed-poll-api-client", () => ({
  getFee: vi.fn(),
  createPayment: vi.fn()
}));

const CONFIG = { baseUrl: "http://deed-poll-api.test", timeoutMs: 500 };
const RETURN_URL = "https://deed-poll.test/payment-return";
const ENV = { ...process.env };

describe("feeToPay", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getFee).mockResolvedValue({
      ok: true,
      data: { code: "FEE-MOCK-0001", version: "1", amountPence: 4200, description: "Mock fee" }
    });
  });

  it("should return the amount the API resolved for this application", async () => {
    const outcome = await feeToPay(submitted(), CONFIG);

    expect(outcome).toEqual({ status: "resolved", amountPence: 4200 });
    expect(getFee).toHaveBeenCalledWith("app-1", CONFIG);
  });

  it("should keep no fee code, version or description, so none of them can be displayed or logged", async () => {
    const outcome = await feeToPay(submitted(), CONFIG);

    expect(Object.keys(outcome)).toEqual(["status", "amountPence"]);
  });

  it("should not ask for a fee before an application has been submitted", async () => {
    const outcome = await feeToPay({ answers: {}, visited: [] }, CONFIG);

    expect(outcome).toEqual({ status: "not-submitted" });
    expect(getFee).not.toHaveBeenCalled();
  });

  it("should report a failed fee lookup as the kind of failure it was", async () => {
    vi.mocked(getFee).mockResolvedValue({ ok: false, error: { kind: "unavailable", message: "down" } });

    const outcome = await feeToPay(submitted(), CONFIG);

    expect(outcome).toEqual({ status: "failed", error: { kind: "unavailable", message: "down" } });
  });
});

describe("startPayment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Stated rather than defaulted: the destination is now checked against the approved origins, so a
    // test that did not configure one would be testing the refusal path by accident.
    process.env.PAYMENT_REDIRECT_ORIGINS = "https://card.test";
    vi.mocked(createPayment).mockResolvedValue({
      ok: true,
      data: { paymentReference: "RC-1", nextUrl: "https://card.test/pay/RC-1", status: "created" }
    });
  });

  afterEach(() => {
    process.env = { ...ENV };
  });

  it("should hand back the URL the API said to send the browser to", async () => {
    const outcome = await startPayment(submitted(), RETURN_URL, CONFIG);

    expect(outcome).toEqual({ status: "redirect", nextUrl: "https://card.test/pay/RC-1" });
    expect(createPayment).toHaveBeenCalledWith("app-1", RETURN_URL, CONFIG);
  });

  it("should refuse a destination outside the approved origins instead of redirecting to it", async () => {
    // The API owns the choice of card page; it does not own the power to send an applicant anywhere.
    vi.mocked(createPayment).mockResolvedValue({
      ok: true,
      data: { paymentReference: "RC-1", nextUrl: "https://card.test.evil.example/pay/RC-1", status: "created" }
    });

    const outcome = await startPayment(submitted(), RETURN_URL, CONFIG, silentLogger());

    // `invalid-response` lands on the existing technical-failure copy, which offers a retry and says
    // the application was sent — both true here.
    expect(outcome).toEqual({ status: "failed", error: { kind: "invalid-response", message: expect.stringContaining("approved origins") } });
  });

  it("should refuse a relative destination, which res.redirect would treat as a path on this app", async () => {
    vi.mocked(createPayment).mockResolvedValue({
      ok: true,
      data: { paymentReference: "RC-1", nextUrl: "/pay/RC-1", status: "created" }
    });

    const outcome = await startPayment(submitted(), RETURN_URL, CONFIG, silentLogger());

    expect(outcome.status).toBe("failed");
  });

  it("should log the refused origin and never the URL, because the path carries the payment id", async () => {
    const logger = { error: vi.fn() };
    vi.mocked(createPayment).mockResolvedValue({
      ok: true,
      data: { paymentReference: "RC-1", nextUrl: "https://card.test.evil.example/pay/RC-1", status: "created" }
    });

    await startPayment(submitted(), RETURN_URL, CONFIG, logger);

    const logged = String(logger.error.mock.calls[0]?.[0]);
    expect(logged).toContain("https://card.test.evil.example");
    expect(logged).not.toContain("RC-1");
  });

  it("should not log or refuse anything when the destination is approved", async () => {
    const logger = { error: vi.fn() };

    const outcome = await startPayment(submitted(), RETURN_URL, CONFIG, logger);

    expect(outcome.status).toBe("redirect");
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("should resolve the payment's status rather than reporting an error when the API says conflict", async () => {
    // A conflict means the API will not start a payment in this state, which usually means one already
    // succeeded. Showing a failure there would invite a second payment for a completed one.
    vi.mocked(createPayment).mockResolvedValue({ ok: false, error: { kind: "conflict", message: "already paid" } });

    const outcome = await startPayment(submitted(), RETURN_URL, CONFIG);

    expect(outcome).toEqual({ status: "resolve-status" });
  });

  it("should report any other failure as the kind of failure it was", async () => {
    vi.mocked(createPayment).mockResolvedValue({ ok: false, error: { kind: "timeout", message: "no answer" } });

    const outcome = await startPayment(submitted(), RETURN_URL, CONFIG);

    expect(outcome).toEqual({ status: "failed", error: { kind: "timeout", message: "no answer" } });
  });

  it("should not start a payment before an application has been submitted", async () => {
    const outcome = await startPayment({ answers: {}, visited: [] }, RETURN_URL, CONFIG);

    expect(outcome).toEqual({ status: "not-submitted" });
    expect(createPayment).not.toHaveBeenCalled();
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
