/**
 * Start-again against a delayed session write, end to end through `express-session` and the real `GuardedSessionStore`
 * (plan `docs/plans/20261213-start-again-stale-session.md`, OWASP finding D2).
 *
 * `guarded-session-store.test.ts` needs a real Redis and skips without one; this must run in `yarn test` everywhere,
 * so the store talks to an in-process double that implements only the seven scripts it sends. The double restates the
 * Lua's outcomes, not Redis's atomicity: what is under test is the session lifecycle above the store.
 */
import { randomUUID } from "node:crypto";
import { deleteDraft } from "@hmcts/deed-poll-api-client";
import { getJourney, setApplicationId } from "@hmcts/deed-poll-journey";
import express, { type Express } from "express";
import session from "express-session";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signedInCitizen, signIn } from "../../auth/citizen-session.js";
import { GuardedSessionStore, type SessionRedis } from "../../auth/guarded-session-store.js";
import { endSessionUrl } from "../../auth/idam.js";
import { requireCitizen } from "../../auth/require-citizen.js";
import { IDLE_SECONDS, sessionLifetime, sessionStoreTtl } from "../../auth/session-lifetime.js";
import { sessionWriteRefusals } from "../../auth/session-write-refusals.js";
import { paymentReturnPath } from "../../payment/payment-paths.js";
import { sessionCookieName, sessionSettings } from "../../security/session.js";
import { POST as startAgain } from "./start-again.js";

vi.mock("@hmcts/deed-poll-api-client");
vi.mock("../../auth/idam.js", () => ({ endSessionUrl: vi.fn() }));
vi.mock("../../auth/idam-settings.js", () => ({ readIdamSettings: vi.fn(() => ({})) }));

const PREFIX = "test-start-again:";
const NOW = 1_800_000_000;
const IDAM_END_SESSION = "https://idam.example/o/endSession?post_logout_redirect_uri=%2Fsession-timed-out";
const OLD_DRAFT = randomUUID();

let redis: FakeSessionRedis;
let gate: SlowRequestGate;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW * 1000);
  vi.mocked(deleteDraft).mockResolvedValue({ ok: true, data: undefined });
  vi.mocked(endSessionUrl).mockResolvedValue(IDAM_END_SESSION);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  redis = fakeSessionRedis();
  gate = slowRequestGate();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("start-again and a request still holding the old session", () => {
  it("should not let a delayed save bring back the abandoned draft or its payment hand-over", async () => {
    const app = testApp();
    const oldCookie = await signInWithHandedOverDraft(app);
    const oldSid = sidOf(oldCookie);

    // Arrange: request A has read the session, and is still waiting on something, when start-again runs.
    const slow = request(app)
      .get("/slow")
      .set("Cookie", oldCookie)
      .then((response) => response);
    await gate.reached;

    // Act
    const started = await request(app).post("/start-again").set("Cookie", oldCookie);
    gate.release();
    await slow;

    // Assert
    expect(started.status).toBe(303);
    const newCookie = sessionCookie(started.headers["set-cookie"]);
    expect(sidOf(newCookie)).not.toBe(oldSid);
    expect(redis.has(oldSid)).toBe(false);
    expect(redis.allBodies().some((body) => body.includes(OLD_DRAFT) || body.includes("paymentHandedOver"))).toBe(false);
    const record = redis.session(sidOf(newCookie));
    expect(record?.citizenSignIn?.citizen?.uid).toBe("citizen-1");
    expect(record?.deedPollJourney).toBeUndefined();
    expect(record?.eligibility).toBeUndefined();
  });

  it("should refuse a delayed save of the old session even when the store cannot destroy its record", async () => {
    const app = testApp();
    const oldCookie = await signInWithHandedOverDraft(app);
    const oldSid = sidOf(oldCookie);
    const slow = request(app)
      .get("/slow")
      .set("Cookie", oldCookie)
      .then((response) => response);
    await gate.reached;
    // Both regenerate's destroy and start-again's second try fail, so the old record is kept, emptied.
    redis.failDeletes(2);

    const started = await request(app).post("/start-again").set("Cookie", oldCookie);
    gate.release();
    await slow;

    expect(started.status).toBe(303);
    expect(sidOf(sessionCookie(started.headers["set-cookie"]))).not.toBe(oldSid);
    expect(redis.has(oldSid)).toBe(true);
    expect(redis.session(oldSid)?.citizenSignIn).toBeUndefined();
    const afterwards = await request(app).get(paymentReturnPath(OLD_DRAFT)).set("Cookie", oldCookie).set("sec-fetch-mode", "navigate");
    expect(afterwards.status).toBe(302);
    expect(afterwards.headers.location).toBe(`/login?returnTo=${encodeURIComponent(paymentReturnPath(OLD_DRAFT))}`);
    expect(redis.allBodies().some((body) => body.includes(OLD_DRAFT) || body.includes("paymentHandedOver"))).toBe(false);
  });

  it("should treat the old cookie as signed out afterwards, never as either citizen", async () => {
    const app = testApp();
    const oldCookie = await signInWithHandedOverDraft(app);
    const slow = request(app)
      .get("/slow")
      .set("Cookie", oldCookie)
      .then((response) => response);
    await gate.reached;
    await request(app).post("/start-again").set("Cookie", oldCookie);
    gate.release();
    await slow;

    const response = await request(app).get(paymentReturnPath(OLD_DRAFT)).set("Cookie", oldCookie).set("sec-fetch-mode", "navigate");

    expect(response.status).toBe(302);
    expect(response.headers.location).toBe(`/login?returnTo=${encodeURIComponent(paymentReturnPath(OLD_DRAFT))}`);
    expect(response.text).not.toContain("served");
  });

  it("should end the IDAM session on an idle return to the abandoned draft's payment path", async () => {
    const app = testApp();
    const oldCookie = await signInWithHandedOverDraft(app);
    const slow = request(app)
      .get("/slow")
      .set("Cookie", oldCookie)
      .then((response) => response);
    await gate.reached;
    const started = await request(app).post("/start-again").set("Cookie", oldCookie);
    gate.release();
    await slow;
    const newCookie = sessionCookie(started.headers["set-cookie"]);
    vi.setSystemTime((NOW + IDLE_SECONDS + 1) * 1000);

    const response = await request(app).get(paymentReturnPath(OLD_DRAFT)).set("Cookie", newCookie).set("sec-fetch-mode", "navigate");

    // The ordinary timed-out path, not the slow-payer one that redirects to `/login` and leaves IDAM's session alone.
    expect(response.status).toBe(303);
    expect(response.headers.location).toBe(IDAM_END_SESSION);
    expect(endSessionUrl).toHaveBeenCalledWith(expect.anything(), "id-token", "/session-timed-out");
    expect(redis.has(sidOf(newCookie))).toBe(false);
  });

  it("should still take the slow-payer path for the session that handed the draft over, so the test above discriminates", async () => {
    const app = testApp();
    const cookie = await signInWithHandedOverDraft(app);
    vi.setSystemTime((NOW + IDLE_SECONDS + 1) * 1000);

    const response = await request(app).get(paymentReturnPath(OLD_DRAFT)).set("Cookie", cookie).set("sec-fetch-mode", "navigate");

    expect(response.status).toBe(303);
    expect(response.headers.location).toBe(`/login?returnTo=${encodeURIComponent(paymentReturnPath(OLD_DRAFT))}`);
    expect(endSessionUrl).not.toHaveBeenCalled();
  });
});

/** The middleware `app.ts` mounts around the session, in its order, with stand-ins for the routes the test needs. */
function testApp(): Express {
  const app = express();
  app.use(session({ ...sessionSettings("test-secret", false), store: new GuardedSessionStore({ client: redis, prefix: PREFIX, ttl: sessionStoreTtl }) }));
  app.use(sessionWriteRefusals());
  app.use(sessionLifetime());

  // Signs in through the real `signIn`, then hands the draft to Pay as `pay-for-application.ts` records it.
  app.get("/test/sign-in", async (req, res) => {
    await signIn(req, { uid: "citizen-1", accessToken: "access-token", idToken: "id-token", expiresAt: NOW + 4 * 60 * 60 });
    const journey = getJourney(req.session);
    setApplicationId(journey, OLD_DRAFT);
    journey.paymentHandedOver = { applicationId: OLD_DRAFT, at: NOW };
    res.sendStatus(204);
  });

  app.use(requireCitizen());

  // A request that read the session before start-again, changes it, and is saved by `express-session` at the end.
  app.get("/slow", async (req, res) => {
    gate.arrive();
    await gate.released;
    getJourney(req.session).paymentChecks = 1;
    res.send("slow");
  });
  app.post("/start-again", startAgain);
  app.get("/payment-return/:id", (req, res) => {
    res.send(`served ${signedInCitizen(req.session)?.uid}`);
  });
  return app;
}

async function signInWithHandedOverDraft(app: Express): Promise<string> {
  const response = await request(app).get("/test/sign-in");
  return sessionCookie(response.headers["set-cookie"]);
}

function sessionCookie(header: string | string[] | undefined): string {
  const cookies = Array.isArray(header) ? header : header ? [header] : [];
  const cookie = cookies.find((value) => value.startsWith(`${sessionCookieName(false)}=`));
  if (!cookie) throw new Error("no session cookie was set");
  return cookie.split(";")[0] as string;
}

/** The session id inside a signed `connect.sid=s:<id>.<signature>` cookie. */
function sidOf(cookie: string): string {
  const value = decodeURIComponent(cookie.slice(cookie.indexOf("=") + 1));
  return value.slice(2, value.lastIndexOf("."));
}

function slowRequestGate(): SlowRequestGate {
  let arrive = () => {};
  let release = () => {};
  const reached = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { reached, released, arrive, release };
}

/**
 * Each record a hash of `inc`, `rev` and `sess`, as the store keeps it. Scripts are recognised by what only each
 * contains; one the double does not know fails loudly rather than answering as some other.
 */
function fakeSessionRedis(): FakeSessionRedis {
  const records = new Map<string, { inc: string; rev: number; sess: string }>();
  let deletesToFail = 0;

  const client: SessionRedis = {
    async eval(script, { keys, arguments: args }) {
      const key = keys[0] as string;
      const current = records.get(key);
      if (script.includes("EXISTS")) {
        if (current) return 0;
        records.set(key, { inc: args[0] as string, rev: 1, sess: args[1] as string });
        return 1;
      }
      if (script.includes("'inc', ARGV[2]")) {
        if (!current) return -1;
        if (current.inc !== args[0]) return -2;
        records.set(key, { inc: args[1] as string, rev: current.rev + 1, sess: args[2] as string });
        return current.rev + 1;
      }
      if (script.includes("HINCRBY")) {
        if (!current) return -1;
        if (current.inc !== args[0]) return -2;
        records.set(key, { ...current, rev: current.rev + 1, sess: args[2] as string });
        return current.rev + 1;
      }
      if (script.includes("'DEL'")) {
        if (deletesToFail > 0) {
          deletesToFail -= 1;
          throw new Error("store blip");
        }
        return records.delete(key) ? 1 : 0;
      }
      if (script.includes("if not inc then return -1")) {
        if (!current) return -1;
        return current.inc === args[0] ? 1 : -2;
      }
      if (script.includes("then return 0 end")) return current && current.inc === args[0] ? 1 : 0;
      if (script.includes("HMGET")) return current ? [current.inc, String(current.rev), current.sess] : [null, null, null];
      throw new Error("the fake Redis does not know this script");
    }
  };

  return {
    ...client,
    failDeletes: (count) => {
      deletesToFail = count;
    },
    has: (sid) => records.has(PREFIX + sid),
    session: (sid) => {
      const record = records.get(PREFIX + sid);
      return record ? (JSON.parse(record.sess) as StoredSession) : undefined;
    },
    allBodies: () => [...records.values()].map((record) => record.sess)
  };
}

interface SlowRequestGate {
  reached: Promise<void>;
  released: Promise<void>;
  arrive: () => void;
  release: () => void;
}

interface StoredSession {
  citizenSignIn?: { citizen?: { uid: string } };
  deedPollJourney?: unknown;
  eligibility?: unknown;
}

interface FakeSessionRedis extends SessionRedis {
  failDeletes(count: number): void;
  has(sid: string): boolean;
  session(sid: string): StoredSession | undefined;
  allBodies(): string[];
}
