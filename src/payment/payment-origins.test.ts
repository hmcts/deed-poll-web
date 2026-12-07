import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { approvePaymentRedirect, paymentRedirectOrigins } from "./payment-origins.js";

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

  it("should not fall back to the API origin in a deployed environment", () => {
    // Plan decision 11, reversing the earlier "recoverable" policy: while this list only fed a CSP,
    // substituting the API's origin was harmless; now that it also authorises an external redirect,
    // quietly substituting a different origin is a permissive decision taken for whoever misconfigured it.
    process.env.NODE_ENV = "production";
    delete process.env.PAYMENT_REDIRECT_ORIGINS;
    process.env.DEED_POLL_API_URL = "https://deed-poll-api.aat.platform.hmcts.net";

    expect(paymentRedirectOrigins()).toEqual([]);
    expect(logged.mock.calls.map(([message]) => message).join("\n")).toContain("No payment hand-over will be permitted");
  });

  it("should refuse to start in a deployed environment when the value is set and unusable", () => {
    // The dangerous case, and the reason this throws rather than degrading: an operator set the variable,
    // every entry was unusable, and the old behaviour silently named deed-poll-api's origin instead.
    process.env.NODE_ENV = "production";
    process.env.PAYMENT_REDIRECT_ORIGINS = "card.payments.service.gov.uk";

    expect(() => paymentRedirectOrigins()).toThrow(/set but yielded no usable origin/);
  });

  it("should still accept usable origins in a deployed environment", () => {
    process.env.NODE_ENV = "production";
    process.env.PAYMENT_REDIRECT_ORIGINS = "https://card.payments.service.gov.uk";

    expect(paymentRedirectOrigins()).toEqual(["https://card.payments.service.gov.uk"]);
  });

  it("should never emit a wildcard as a source, whatever is configured", () => {
    // A wildcard in `form-action` would permit a hand-over to any host under it, and the browser is the
    // only thing enforcing that directive. Neither form parses as a URL, so both are dropped.
    process.env.PAYMENT_REDIRECT_ORIGINS = "https://*.payments.service.gov.uk,*";
    process.env.DEED_POLL_API_URL = "https://deed-poll-api.aat.platform.hmcts.net";

    const origins = paymentRedirectOrigins();

    expect(origins.some((origin) => origin.includes("*"))).toBe(false);
  });
});

describe("approvePaymentRedirect", () => {
  const APPROVED = ["https://card.payments.service.gov.uk"];

  afterEach(() => {
    process.env = { ...ENV };
  });

  it("should approve an https destination at an approved origin, whatever its path", () => {
    expect(approvePaymentRedirect("https://card.payments.service.gov.uk/secure/abc-123", APPROVED)).toEqual({ ok: true });
  });

  it("should refuse an origin that is not on the list", () => {
    expect(approvePaymentRedirect("https://pay.example/secure/abc-123", APPROVED)).toEqual({ ok: false, origin: "https://pay.example" });
  });

  it("should refuse a lookalike hostname that merely starts with an approved origin", () => {
    // The hole a `startsWith` check would leave, and the reason the comparison is on `URL.origin`.
    expect(approvePaymentRedirect("https://card.payments.service.gov.uk.evil.example/secure", APPROVED)).toEqual({
      ok: false,
      origin: "https://card.payments.service.gov.uk.evil.example"
    });
  });

  it("should refuse a subdomain of an approved origin", () => {
    expect(approvePaymentRedirect("https://secure.card.payments.service.gov.uk/pay", APPROVED).ok).toBe(false);
  });

  it("should refuse the same host over http, even though the origin is configured", () => {
    // A card page over http is one anybody on the path can rewrite. `URL.origin` includes the scheme,
    // so this is refused as an unapproved origin rather than needing a separate rule.
    expect(approvePaymentRedirect("http://card.payments.service.gov.uk/secure", APPROVED).ok).toBe(false);
  });

  it("should refuse a destination on a different port", () => {
    expect(approvePaymentRedirect("https://card.payments.service.gov.uk:8443/secure", APPROVED).ok).toBe(false);
  });

  it("should refuse a relative destination, reporting no origin", () => {
    // `res.redirect` would treat this as a path on this app, so the applicant would never reach a card
    // page and the failure would look like a routing bug.
    expect(approvePaymentRedirect("/secure/abc-123", APPROVED)).toEqual({ ok: false, origin: null });
  });

  it("should refuse a malformed or empty destination, reporting no origin", () => {
    expect(approvePaymentRedirect("", APPROVED)).toEqual({ ok: false, origin: null });
    expect(approvePaymentRedirect("https://", APPROVED)).toEqual({ ok: false, origin: null });
    expect(approvePaymentRedirect("not a url", APPROVED)).toEqual({ ok: false, origin: null });
  });

  it("should refuse a javascript: destination even if somebody configures its origin", () => {
    // `new URL("javascript:alert(1)").origin` is "null", so this cannot be configured into approval.
    expect(approvePaymentRedirect("javascript:alert(1)", ["null"]).ok).toBe(false);
  });

  it("should approve the local mock's http card page outside production, so yarn dev and e2e work", () => {
    delete process.env.NODE_ENV;

    expect(approvePaymentRedirect("http://localhost:3200/__mock/card/RC-1", ["http://localhost:3200"])).toEqual({ ok: true });
    expect(approvePaymentRedirect("http://127.0.0.1:3200/__mock/card/RC-1", ["http://127.0.0.1:3200"])).toEqual({ ok: true });
  });

  it("should refuse the local mock's http card page in production", () => {
    // The mock is not deployed, so this only happens when a deployed pod is still pointing at it — and
    // then refusing is the correct outcome rather than sending an applicant to a stand-in card page.
    process.env.NODE_ENV = "production";

    expect(approvePaymentRedirect("http://localhost:3200/__mock/card/RC-1", ["http://localhost:3200"]).ok).toBe(false);
  });

  it("should take its origins from the configured list when none is passed", () => {
    process.env.PAYMENT_REDIRECT_ORIGINS = "https://card.payments.service.gov.uk";

    expect(approvePaymentRedirect("https://card.payments.service.gov.uk/secure")).toEqual({ ok: true });
    expect(approvePaymentRedirect("https://pay.example/secure").ok).toBe(false);
  });

  it("should authorise by origin only when a configured entry carries a path", () => {
    // Worth pinning because it is a plausible operator misunderstanding: a path in the configuration
    // reads like a constraint and is not one. `form-action` cannot express it either.
    process.env.PAYMENT_REDIRECT_ORIGINS = "https://card.payments.service.gov.uk/secure";

    expect(approvePaymentRedirect("https://card.payments.service.gov.uk/somewhere-else")).toEqual({ ok: true });
  });

  it("should refuse everything when nothing is configured and the API origin is unusable", () => {
    process.env.PAYMENT_REDIRECT_ORIGINS = "not a url";
    process.env.DEED_POLL_API_URL = "also not a url";

    expect(approvePaymentRedirect("https://card.payments.service.gov.uk/secure").ok).toBe(false);
  });
});

/**
 * That these origins reach the CSP at all.
 *
 * The starter's own tests prove `configureHelmet` puts given sources into `form-action`, and the tests
 * above prove what this module yields. Neither notices if `app.ts` stops passing one to the other — and
 * `form-action` would then quietly fall back to `'self'`, which blocks the hand-over in the browser with
 * no server-side trace at all. Read the source, in the same spirit as `csrf-forms.test.ts`: a page-level
 * test cannot see it, and an e2e test in a real browser is the only other thing that can.
 */
describe("the form-action wiring in app.ts", () => {
  const APP = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../app.ts"), "utf8");

  it("should pass the payment redirect origins to helmet as form-action sources", () => {
    expect(APP).toMatch(/configureHelmet\(\{[^}]*formActionSources:\s*\[\.\.\.paymentRedirectOrigins\(\)/);
  });

  it("should add IDAM's origin, so signing out and a timed-out form can redirect to its end-session", () => {
    expect(APP).toMatch(/formActionSources:\s*\[\.\.\.paymentRedirectOrigins\(\), new URL\(readIdamSettings\(\)\.issuerUrl\)\.origin\]/);
  });

  it("should name no origin of its own, so this module stays the only source of them", () => {
    // A literal card-page host in `app.ts` would be a second list, and the one nobody updates.
    expect(APP).not.toMatch(/payments\.service\.gov\.uk/);
  });
});
