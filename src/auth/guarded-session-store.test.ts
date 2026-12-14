/**
 * The guarded store against a real Redis, because what it guarantees is Redis's own atomicity, and a double of the
 * client could only restate the Lua. Skipped when no Redis is reachable on 127.0.0.1:6379, as deed-poll-admin's is.
 *
 * The prefix is unique per run, and only keys under it are removed afterwards: the database may be shared.
 */
import { randomUUID } from "node:crypto";
import type { SessionData } from "express-session";
import { createClient } from "redis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GuardedSessionStore, SessionWriteRefusedError } from "./guarded-session-store.js";

const PREFIX = `test-web-guarded-${randomUUID()}:`;
const COOKIE = { originalMaxAge: 60_000, httpOnly: true, path: "/" };
const redisReachable = await reachable();

describe.skipIf(!redisReachable)("the guarded session store", () => {
  let client: ReturnType<typeof createClient>;
  let store: GuardedSessionStore;

  beforeAll(async () => {
    client = createClient({ url: "redis://127.0.0.1:6379" });
    await client.connect();
    store = new GuardedSessionStore({ client, prefix: PREFIX, ttl: () => 60 });
  });

  afterAll(async () => {
    const keys = await client.keys(`${PREFIX}*`);
    if (keys.length > 0) await client.del(keys);
    await client.quit();
  });

  it("should store a new session and read it back", async () => {
    const sid = randomUUID();

    await set(store, sid, session({ answer: "a" }));

    expect(await get(store, sid)).toMatchObject({ answer: "a" });
  });

  it("should refuse to write back a session that was destroyed while a request still held it", async () => {
    // The E01 race: sign-out destroys the record while another request, already holding the session, saves at the end.
    const sid = randomUUID();
    await set(store, sid, session({ signedIn: true }));
    const heldByAnotherRequest = await get(store, sid);

    await destroy(store, sid);

    // The same object the request loaded, as express-session saves it, so it carries the version it was read at.
    await expect(set(store, sid, Object.assign(heldByAnotherRequest as SessionData, { lastSeen: 1 }))).rejects.toThrow(SessionWriteRefusedError);
    expect(await get(store, sid)).toBeNull();
  });

  it("should let the later of two overlapping requests win, rather than lose a write behind an ordinary page", async () => {
    const sid = randomUUID();
    await set(store, sid, session({ n: 0 }));
    const first = (await get(store, sid)) as SessionData;
    const second = (await get(store, sid)) as SessionData;

    await set(store, sid, Object.assign(first, { n: 1 }));
    await set(store, sid, Object.assign(second, { n: 2 }));

    expect(await get(store, sid)).toMatchObject({ n: 2 });
  });

  it("should refuse a write to a session regenerated under the same id since it was read", async () => {
    const sid = randomUUID();
    await set(store, sid, session({ owner: "before" }));
    const stale = (await get(store, sid)) as SessionData;
    await destroy(store, sid);
    await set(store, sid, session({ owner: "after" }));

    await expect(set(store, sid, Object.assign(stale, { owner: "stale" }))).rejects.toMatchObject({ reason: "conflict" });
    expect(await get(store, sid)).toMatchObject({ owner: "after" });
  });

  it("should keep a reincarnated session, and refuse a write from a request that read it before", async () => {
    const sid = randomUUID();
    await set(store, sid, session({ draft: "abandoned" }));
    const stale = (await get(store, sid)) as SessionData;
    const clearing = (await get(store, sid)) as SessionData;

    await reincarnate(store, sid, Object.assign(clearing, { draft: undefined }));

    await expect(set(store, sid, Object.assign(stale, { draft: "abandoned", n: 1 }))).rejects.toMatchObject({ reason: "conflict" });
    expect(await get(store, sid)).not.toHaveProperty("draft");
    await set(store, sid, Object.assign(clearing, { n: 2 }));
    expect(await get(store, sid)).toMatchObject({ n: 2 });
  });

  it("should not reincarnate a session that was destroyed since it was read", async () => {
    const sid = randomUUID();
    await set(store, sid, session({ n: 0 }));
    const held = (await get(store, sid)) as SessionData;
    await destroy(store, sid);

    await expect(reincarnate(store, sid, held)).rejects.toMatchObject({ reason: "missing" });
    expect(await get(store, sid)).toBeNull();
  });

  it("should not create a session for an id that already exists", async () => {
    const sid = randomUUID();
    await set(store, sid, session({ owner: "first" }));

    await expect(set(store, sid, session({ owner: "second" }))).rejects.toMatchObject({ reason: "exists" });
    expect(await get(store, sid)).toMatchObject({ owner: "first" });
  });

  it("should give each record the TTL the rule asks for", async () => {
    const sid = randomUUID();
    const timed = new GuardedSessionStore({ client, prefix: PREFIX, ttl: () => 123 });

    await set(timed, sid, session({}));

    expect(await client.ttl(`${PREFIX}${sid}`)).toBeGreaterThan(100);
  });
});

function session(data: Record<string, unknown>): SessionData {
  return { cookie: COOKIE, ...data } as unknown as SessionData;
}

function set(store: GuardedSessionStore, sid: string, sess: SessionData): Promise<void> {
  return new Promise((resolve, reject) => store.set(sid, sess, (error) => (error ? reject(error) : resolve())));
}

function get(store: GuardedSessionStore, sid: string): Promise<SessionData | null | undefined> {
  return new Promise((resolve, reject) => store.get(sid, (error, sess) => (error ? reject(error) : resolve(sess))));
}

function destroy(store: GuardedSessionStore, sid: string): Promise<void> {
  return new Promise((resolve, reject) => store.destroy(sid, (error) => (error ? reject(error) : resolve())));
}

function reincarnate(store: GuardedSessionStore, sid: string, sess: SessionData): Promise<void> {
  return new Promise((resolve, reject) => store.reincarnate(sid, sess, (error) => (error ? reject(error) : resolve())));
}

async function reachable(): Promise<boolean> {
  const probe = createClient({ url: "redis://127.0.0.1:6379", socket: { connectTimeout: 500, reconnectStrategy: false } });
  probe.on("error", () => {});
  try {
    await probe.connect();
    await probe.quit();
    return true;
  } catch {
    return false;
  }
}
