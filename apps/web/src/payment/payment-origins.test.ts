import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { paymentRedirectOrigins } from "./payment-origins.js";

const ENV = { ...process.env };

describe("paymentRedirectOrigins", () => {
  let logged: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    logged = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    process.env = { ...ENV };
    vi.restoreAllMocks();
  });

  it("should fall back to the API's own origin, so yarn dev and the e2e suite reach the mock card page", () => {
    delete process.env.PAYMENT_REDIRECT_ORIGINS;
    delete process.env.DEED_POLL_API_URL;

    expect(paymentRedirectOrigins()).toEqual(["http://localhost:3200"]);
  });

  it("should use the configured origins in preference to the API's", () => {
    process.env.DEED_POLL_API_URL = "https://deed-poll-api.aat.platform.hmcts.net";
    process.env.PAYMENT_REDIRECT_ORIGINS = "https://card.payments.service.gov.uk";

    expect(paymentRedirectOrigins()).toEqual(["https://card.payments.service.gov.uk"]);
  });

  it("should accept several origins as a comma-separated list, ignoring surrounding space", () => {
    process.env.PAYMENT_REDIRECT_ORIGINS = " https://card.payments.service.gov.uk , https://www.payments.service.gov.uk ";

    expect(paymentRedirectOrigins()).toEqual(["https://card.payments.service.gov.uk", "https://www.payments.service.gov.uk"]);
  });

  it("should reduce a value with a path on it to its origin", () => {
    // `form-action` matches by origin, so keeping the path would record a permission narrower than the
    // one actually granted.
    process.env.PAYMENT_REDIRECT_ORIGINS = "https://card.payments.service.gov.uk/secure/abc123";

    expect(paymentRedirectOrigins()).toEqual(["https://card.payments.service.gov.uk"]);
  });

  it("should drop an unusable entry rather than emitting it as a CSP source", () => {
    process.env.PAYMENT_REDIRECT_ORIGINS = "card.payments.service.gov.uk,,https://card.payments.service.gov.uk";

    expect(paymentRedirectOrigins()).toEqual(["https://card.payments.service.gov.uk"]);
  });

  it("should return no origins rather than throwing when nothing usable is configured at all", () => {
    // A service that starts and cannot take a payment is recoverable; one that will not start because an
    // environment variable is malformed is an outage.
    process.env.PAYMENT_REDIRECT_ORIGINS = "not a url";
    process.env.DEED_POLL_API_URL = "also not a url";

    expect(paymentRedirectOrigins()).toEqual([]);
  });

  it("should name the entries it dropped, because the CSP that results fails only in the browser", () => {
    process.env.PAYMENT_REDIRECT_ORIGINS = "card.payments.service.gov.uk,https://www.payments.service.gov.uk";

    paymentRedirectOrigins();

    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged.mock.calls[0][0]).toContain("card.payments.service.gov.uk");
  });

  it("should say the fallback will block the payment when the configured value yields nothing usable", () => {
    // The dangerous case: the operator set the variable, every entry was unusable, and the CSP silently
    // names deed-poll-api's origin instead of the card page's.
    process.env.PAYMENT_REDIRECT_ORIGINS = "card.payments.service.gov.uk";
    process.env.DEED_POLL_API_URL = "https://deed-poll-api.aat.platform.hmcts.net";

    expect(paymentRedirectOrigins()).toEqual(["https://deed-poll-api.aat.platform.hmcts.net"]);
    expect(logged.mock.calls.map(([message]) => message).join("\n")).toContain("falling back to the deed-poll-api origin");
  });

  it("should stay quiet when every configured entry is usable", () => {
    process.env.PAYMENT_REDIRECT_ORIGINS = "https://card.payments.service.gov.uk";

    paymentRedirectOrigins();

    expect(logged).not.toHaveBeenCalled();
  });
});
