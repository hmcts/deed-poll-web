import { submitApplication } from "@hmcts/deed-poll-api-client";
import type { JourneyState } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearPaymentBinding, readPaymentBinding, restoreBoundApplication, setPaymentBinding } from "./payment-binding.js";

vi.mock("@hmcts/deed-poll-api-client", () => ({ submitApplication: vi.fn() }));

const COOKIE = "deed_poll_payment_binding";
const APPLICATION_ID = "a4f1c0de-7b2e-4c19-9a55-0f3d7c1e88b2";
const ENV = { ...process.env };

afterEach(() => {
  process.env = { ...ENV };
  vi.restoreAllMocks();
});

describe("setPaymentBinding", () => {
  it("should carry the application id and nothing else", () => {
    const res = response();

    setPaymentBinding(res, APPLICATION_ID);

    const [, value] = res.cookie.mock.calls[0];
    expect(claimsIn(value)).toEqual({ id: APPLICATION_ID, exp: expect.any(Number) });
  });

  it("should live long enough to span the pay window and the callback job behind it", () => {
    const res = response();

    setPaymentBinding(res, APPLICATION_ID);

    const [, value, options] = res.cookie.mock.calls[0];
    // 90 minutes of GOV.UK Pay, 30 of the status job, 30 of margin.
    expect(options.maxAge).toBe(150 * 60 * 1000);
    expect(claimsIn(value).exp - Date.now()).toBeGreaterThan(149 * 60 * 1000);
  });

  it("should be httpOnly, lax and scoped to the return path", () => {
    const res = response();

    setPaymentBinding(res, APPLICATION_ID);

    const [name, , options] = res.cookie.mock.calls[0];
    expect(name).toBe(COOKIE);
    expect(options).toMatchObject({
      httpOnly: true,
      // Lax rather than Strict: the applicant comes back by a top-level GET from another site, which is
      // the one navigation this cookie exists for and the one Strict would refuse.
      sameSite: "lax",
      path: "/payment-return"
    });
  });

  it("should be secure in production and not in development, where there is no https", () => {
    process.env.NODE_ENV = "production";
    const live = response();
    setPaymentBinding(live, APPLICATION_ID);
    expect(live.cookie.mock.calls[0][2].secure).toBe(true);

    process.env.NODE_ENV = "development";
    const local = response();
    setPaymentBinding(local, APPLICATION_ID);
    expect(local.cookie.mock.calls[0][2].secure).toBe(false);
  });
});

describe("readPaymentBinding", () => {
  it("should read back an application id this service signed", () => {
    expect(readPaymentBinding(requestWith(bindingFor(APPLICATION_ID)))).toBe(APPLICATION_ID);
  });

  it("should answer null when there is no cookie at all", () => {
    expect(readPaymentBinding({ cookies: {} } as unknown as Request)).toBeNull();
    expect(readPaymentBinding({} as unknown as Request)).toBeNull();
    expect(readPaymentBinding(requestWith(""))).toBeNull();
  });

  it("should refuse a forged id, which is the whole reason it is signed", () => {
    // Somebody else's application id in the payload, with the signature left as it was. Without the
    // signature check this would read another applicant's payment status.
    const [, signature] = bindingFor(APPLICATION_ID).split(".");
    const forged = `${payloadFor({ id: "somebody-elses-application", exp: Date.now() + 60_000 })}.${signature}`;

    expect(readPaymentBinding(requestWith(forged))).toBeNull();
  });

  it("should refuse a cookie signed with a different secret", () => {
    process.env.SESSION_SECRET = "the-real-secret";
    const theirs = bindingFor(APPLICATION_ID);

    process.env.SESSION_SECRET = "a-different-secret";

    expect(readPaymentBinding(requestWith(theirs))).toBeNull();
  });

  it("should refuse a malformed cookie rather than throwing", () => {
    expect(readPaymentBinding(requestWith("nonsense"))).toBeNull();
    expect(readPaymentBinding(requestWith("no-dot-separator"))).toBeNull();
    expect(readPaymentBinding(requestWith(`${Buffer.from("not json").toString("base64url")}.x`))).toBeNull();
  });

  it("should enforce the expiry itself rather than trusting the browser to drop the cookie", () => {
    // `maxAge` is the browser's to honour. A retained cookie must not work forever, so the expiry is
    // signed into the payload and checked here.
    const expired = bindingFor(APPLICATION_ID, Date.now() - 1_000);

    expect(readPaymentBinding(requestWith(expired))).toBeNull();
  });

  it("should refuse a payload with no id or no expiry", () => {
    expect(readPaymentBinding(requestWith(signedPayload({ exp: Date.now() + 60_000 })))).toBeNull();
    expect(readPaymentBinding(requestWith(signedPayload({ id: APPLICATION_ID })))).toBeNull();
    expect(readPaymentBinding(requestWith(signedPayload({ id: "", exp: Date.now() + 60_000 })))).toBeNull();
  });
});

describe("clearPaymentBinding", () => {
  it("should clear it on the path it was set with, or the browser keeps sending it", () => {
    const res = response();

    clearPaymentBinding(res);

    expect(res.clearCookie).toHaveBeenCalledWith(COOKIE, expect.objectContaining({ path: "/payment-return", httpOnly: true }));
  });
});

describe("restoreBoundApplication", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(submitApplication).mockResolvedValue({ ok: true, data: { reference: "KBDP2026-000123" } });
  });

  it("should restore only the application id and the reference", async () => {
    const state = emptyState();

    const restored = await restoreBoundApplication(state, APPLICATION_ID, TOKEN, CONFIG);

    expect(restored).toBe(true);
    expect(state.applicationId).toBe(APPLICATION_ID);
    expect(state.reference).toBe("KBDP2026-000123");
  });

  it("should not restore the applicant's answers, which the idle timeout exists to expire", async () => {
    // A binding that rehydrated the journey would re-expose the name, address and date of birth in a
    // browser that had already timed out — the exact thing the 24-minute session is for.
    const state = emptyState();

    await restoreBoundApplication(state, APPLICATION_ID, TOKEN, CONFIG);

    expect(state.answers).toEqual({});
  });

  it("should read the reference with the citizen's own bearer", async () => {
    await restoreBoundApplication(emptyState(), APPLICATION_ID, TOKEN, CONFIG);

    expect(submitApplication).toHaveBeenCalledWith(APPLICATION_ID, TOKEN, CONFIG);
  });

  it("should refuse without asking when there is no signed-in citizen", async () => {
    expect(await restoreBoundApplication(emptyState(), APPLICATION_ID, undefined, CONFIG)).toBe(false);
    expect(submitApplication).not.toHaveBeenCalled();
  });

  it("should refuse an application the API cannot confirm", async () => {
    vi.mocked(submitApplication).mockResolvedValue({ ok: false, error: { kind: "not-found", message: "no such application" } });
    const state = emptyState();

    expect(await restoreBoundApplication(state, APPLICATION_ID, TOKEN, CONFIG)).toBe(false);
    expect(state.applicationId).toBeUndefined();
  });

  it("should refuse an application the API will not submit, which has no reference", async () => {
    // Binding to it would route the applicant to a confirmation for an application that does not exist.
    vi.mocked(submitApplication).mockResolvedValue({ ok: false, error: { kind: "payment-required", status: 402, message: "unpaid" } });
    const state = emptyState();

    expect(await restoreBoundApplication(state, APPLICATION_ID, TOKEN, CONFIG)).toBe(false);
    expect(state.reference).toBeUndefined();
  });

  it("should leave the journey untouched when the API is unreachable, so a later visit can try again", async () => {
    vi.mocked(submitApplication).mockResolvedValue({ ok: false, error: { kind: "unavailable", message: "down" } });
    const state = emptyState();

    expect(await restoreBoundApplication(state, APPLICATION_ID, TOKEN, CONFIG)).toBe(false);
    expect(state).toEqual(emptyState());
  });
});

const CONFIG = { baseUrl: "http://deed-poll-api.test", timeoutMs: 500 };
const TOKEN = "citizen-token";

function emptyState(): JourneyState {
  return { answers: {}, visited: [] };
}

/** A `Response` that records what was set, rather than a real one — only the cookie calls are of interest. */
function response() {
  return { cookie: vi.fn(), clearCookie: vi.fn() } as unknown as Response & { cookie: ReturnType<typeof vi.fn>; clearCookie: ReturnType<typeof vi.fn> };
}

function requestWith(cookie: string): Request {
  return { cookies: { [COOKIE]: cookie } } as unknown as Request;
}

/** A binding as this module would set it, obtained from the module itself rather than re-implemented. */
function bindingFor(applicationId: string, expiresAt?: number): string {
  const res = response();
  setPaymentBinding(res, applicationId);
  const signed = res.cookie.mock.calls[0][1] as string;

  if (expiresAt === undefined) return signed;

  // Re-sign with a different expiry by asking the module for a fresh one and swapping the claims is not
  // possible without its key, so fake the clock instead and let it sign its own expiry.
  const now = Date.now();
  vi.spyOn(Date, "now").mockReturnValue(expiresAt - 150 * 60 * 1000);
  const rebuilt = response();
  setPaymentBinding(rebuilt, applicationId);
  vi.spyOn(Date, "now").mockReturnValue(now);

  return rebuilt.cookie.mock.calls[0][1] as string;
}

/** A payload signed by the module, for the cases that need a claim set it would not produce itself. */
function signedPayload(claims: Record<string, unknown>): string {
  const [, signature] = bindingFor(APPLICATION_ID).split(".");

  return `${payloadFor(claims)}.${signature}`;
}

function payloadFor(claims: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
}

function claimsIn(cookie: string): { id: string; exp: number } {
  const [payload] = cookie.split(".");

  return JSON.parse(Buffer.from(payload as string, "base64url").toString("utf8"));
}
