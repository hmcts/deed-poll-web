/**
 * The session store, guarded so that a session once destroyed stays destroyed whatever is still running.
 *
 * `connect-redis` writes with an unconditional `SET`, so any request still holding a loaded session could put it back
 * after logout: a request still waiting on the api, an activity save, or `express-session`'s own end-of-response save. Review
 * finding E01 reproduced exactly that. Here every write is a Lua script, which Redis runs atomically, and the only
 * write that can bring a key into existence is the one for a session this process generated and has never stored.
 *
 * Each record is a hash: `inc`, a random incarnation minted at creation; `rev`, a counter every write increments; and
 * `sess`, the session as JSON. A loaded session carries the `inc` and `rev` it was read at in a `WeakMap` keyed on the
 * session object itself, so `express-session`'s automatic saves carry them too without being told, and nothing the
 * browser sends is consulted — the cookie only says which key to read. A write is refused when the key has gone
 * (revoked or expired), or when its incarnation is another one: a refused
 * write changes nothing and fails its callback with `SessionWriteRefusedError`. Never a fallback to a plain write.
 *
 * Destruction is a plain `DEL` and always wins: after it, no snapshot can satisfy the update script. There is no
 * tombstone because none is needed — a missing key is refused for an update, and only a session that was never
 * stored may be created, under an id `express-session` has just generated. Rev and data share one key and one TTL,
 * so no metadata can outlive, or expire before, the session it describes.
 *
 * **Unlike admin's, an update does not compare `rev`** (Birch's review of the sign-in code, finding 1). Admin refuses
 * a write whose revision has moved and re-applies it in `saveReconciled`; web has no such layer, and its answers are
 * written by `express-session`'s own save at the end of the request, so two overlapping requests (a double click, a
 * second tab, a slow upload) would lose one write silently behind an ordinary page. E01 is about not bringing a
 * destroyed session back, which the missing key and the incarnation already guarantee; between two live requests
 * the last write wins, as it did before this store. `rev` is still counted, for diagnosis.
 *
 * Ported from deed-poll-admin's `src/auth/guarded-session-store.ts` (its E01 fix) without the refresh lease, because
 * this service does not refresh (plan `docs/plans/20261201-citizen-sign-in.md`, decision 5). Its keyspace is its own:
 * see `SESSION_KEY_PREFIX` in `src/app.ts`.
 */
import { randomUUID } from "node:crypto";
import type { Request } from "express";
import { type SessionData, Store } from "express-session";

const READ = "return redis.call('HMGET', KEYS[1], 'inc', 'rev', 'sess')";
const CREATE = `
if redis.call('EXISTS', KEYS[1]) == 1 then return 0 end
redis.call('HSET', KEYS[1], 'inc', ARGV[1], 'rev', '1', 'sess', ARGV[2])
redis.call('EXPIRE', KEYS[1], ARGV[3])
return 1`;
const UPDATE = `
local current = redis.call('HMGET', KEYS[1], 'inc', 'rev')
if not current[1] then return -1 end
if current[1] ~= ARGV[1] then return -2 end
local rev = redis.call('HINCRBY', KEYS[1], 'rev', 1)
redis.call('HSET', KEYS[1], 'sess', ARGV[3])
redis.call('EXPIRE', KEYS[1], ARGV[4])
return rev`;
// Only the incarnation is checked, since a touch changes no data, but it must not extend a different session's key.
const TOUCH = `
if redis.call('HGET', KEYS[1], 'inc') ~= ARGV[1] then return 0 end
return redis.call('EXPIRE', KEYS[1], ARGV[2])`;
// A save of an unchanged session: the key's lifetime is renewed, as by a write, and nothing else.
const KEEP = `
local inc = redis.call('HGET', KEYS[1], 'inc')
if not inc then return -1 end
if inc ~= ARGV[1] then return -2 end
return redis.call('EXPIRE', KEYS[1], ARGV[2])`;
const DESTROY = "return redis.call('DEL', KEYS[1])";
// An update that also mints a new incarnation, in the same atomic step, so no snapshot read before it can write after it.
const REINCARNATE = `
local inc = redis.call('HGET', KEYS[1], 'inc')
if not inc then return -1 end
if inc ~= ARGV[1] then return -2 end
local rev = redis.call('HINCRBY', KEYS[1], 'rev', 1)
redis.call('HSET', KEYS[1], 'inc', ARGV[2], 'sess', ARGV[3])
redis.call('EXPIRE', KEYS[1], ARGV[4])
return rev`;

const REVISION = /^[1-9]\d*$/;

export class GuardedSessionStore extends Store {
  readonly #client: SessionRedis;
  readonly #prefix: string;
  readonly #ttl: (sess: SessionData) => number;
  /** Read results awaiting `createSession`, and the sessions it built from them, each with the version it was read at. */
  readonly #versions = new WeakMap<object, RecordVersion>();
  /** Sessions a create has been sent for, whatever came back; none may be created a second time. */
  readonly #createAttempted = new WeakSet<object>();

  constructor(options: GuardedSessionStoreOptions) {
    super();
    this.#client = options.client;
    this.#prefix = options.prefix;
    this.#ttl = options.ttl;
  }

  override get(sid: string, callback: (err: unknown, session?: SessionData | null) => void): void {
    this.#run(READ, sid, [])
      .then((reply) => {
        const [inc, rev, body] = (reply ?? []) as (string | null)[];
        if (!inc && !rev && !body) return callback(null, null);
        const sess = parseRecord(inc, rev, body);
        // Unreadable is treated as absent, so the request is anonymous rather than signed in on a guess.
        if (!sess) {
          console.warn("session record unreadable: treated as signed out");
          return callback(null, null);
        }
        this.#versions.set(sess, { inc: inc as string, rev: rev as string, data: dataOf(sess) });
        callback(null, sess);
      })
      .catch((error: unknown) => callback(error));
  }

  /** `express-session` builds `req.session` from what `get` returned; the version moves with it. */
  override createSession(req: Request, sess: SessionData) {
    const version = this.#versions.get(sess);
    const session = super.createSession(req, sess);
    if (version) this.#versions.set(session, version);
    return session;
  }

  override set(sid: string, sess: SessionData, callback: (err?: unknown) => void = () => {}): void {
    const ttl = Math.ceil(this.#ttl(sess));
    if (!Number.isSafeInteger(ttl) || ttl <= 0) {
      this.destroy(sid, callback);
      return;
    }
    const body = JSON.stringify(sess);
    const version = this.#versions.get(sess);

    let write: Promise<void>;
    if (!version) {
      write = this.#create(sid, sess, body, ttl);
    } else if (version.data === dataOf(sess)) {
      write = this.#keep(sid, version, ttl);
    } else {
      write = this.#update(sid, sess, version, body, ttl);
    }
    write.then(() => callback(), callback);
  }

  override touch(sid: string, sess: SessionData, callback: () => void = () => {}): void {
    const version = this.#versions.get(sess);
    if (!version) {
      callback();
      return;
    }
    const ttl = Math.ceil(this.#ttl(sess));
    // `express-session` declares this callback without an error, but it forwards one if given, and a failed touch
    // must reach its error handling rather than vanish.
    const done = callback as (err?: unknown) => void;
    this.#run(TOUCH, sid, [version.inc, String(Math.max(1, ttl))]).then(() => done(), done);
  }

  override destroy(sid: string, callback: (err?: unknown) => void = () => {}): void {
    this.#run(DESTROY, sid, []).then(() => callback(), callback);
  }

  /**
   * Write a session it has read under a new incarnation, refusing every request still holding the old one as a destroy
   * would, while keeping the record. For when a destroy cannot be done and the record must not be left as it was.
   */
  reincarnate(sid: string, sess: SessionData, callback: (err?: unknown) => void): void {
    const version = this.#versions.get(sess);
    if (!version) {
      callback(new SessionWriteRefusedError("missing"));
      return;
    }
    const ttl = Math.ceil(this.#ttl(sess));
    if (!Number.isSafeInteger(ttl) || ttl <= 0) {
      this.destroy(sid, callback);
      return;
    }
    const inc = randomUUID();
    this.#run(REINCARNATE, sid, [version.inc, inc, JSON.stringify(sess), String(ttl)])
      .then((rev) => {
        if (rev === -1) throw new SessionWriteRefusedError("missing");
        if (typeof rev !== "number" || rev < 1) throw new SessionWriteRefusedError("conflict");
        this.#versions.set(sess, { inc, rev: String(rev), data: dataOf(sess) });
      })
      .then(() => callback(), callback);
  }

  async #create(sid: string, sess: SessionData, body: string, ttl: number): Promise<void> {
    // Recorded before awaiting: a lost response leaves the outcome unknown, and a later automatic save of this object
    // must not create again, or it could restore a session another instance has since destroyed.
    if (this.#createAttempted.has(sess)) throw new SessionWriteRefusedError("exists");
    this.#createAttempted.add(sess);
    const inc = randomUUID();
    const created = await this.#run(CREATE, sid, [inc, body, String(ttl)]);
    if (created !== 1) throw new SessionWriteRefusedError("exists");
    this.#versions.set(sess, { inc, rev: "1", data: dataOf(sess) });
  }

  /**
   * A save of what was read, the cookie aside, writes nothing and so moves no revision, so an unchanged request does not
   * refuse a concurrent writer for nothing.
   * It still refuses a session that has gone, so no request believes it saved one.
   */
  async #keep(sid: string, version: RecordVersion, ttl: number): Promise<void> {
    const kept = await this.#run(KEEP, sid, [version.inc, String(ttl)]);
    if (kept === -1) throw new SessionWriteRefusedError("missing");
    if (kept !== 1) throw new SessionWriteRefusedError("conflict");
  }

  async #update(sid: string, sess: SessionData, version: RecordVersion, body: string, ttl: number): Promise<void> {
    const rev = await this.#run(UPDATE, sid, [version.inc, version.rev, body, String(ttl)]);
    if (rev === -1) throw new SessionWriteRefusedError("missing");
    if (typeof rev !== "number" || rev < 1) throw new SessionWriteRefusedError("conflict");
    this.#versions.set(sess, { inc: version.inc, rev: String(rev), data: dataOf(sess) });
  }

  #run(script: string, sid: string, args: string[]): Promise<unknown> {
    return this.#client.eval(script, { keys: [this.#prefix + sid], arguments: args });
  }
}

/**
 * A write the store refused because the session it was based on is no longer the one stored. Its message names the
 * reason and never the session id.
 */
export class SessionWriteRefusedError extends Error {
  readonly reason: SessionWriteRefusal;

  constructor(reason: SessionWriteRefusal) {
    super(`session write refused: ${reason}`);
    this.name = "SessionWriteRefusedError";
    this.reason = reason;
  }
}

function parseRecord(inc: string | null, rev: string | null, body: string | null): SessionData | undefined {
  if (!inc || !rev || !body || !REVISION.test(rev)) return undefined;
  try {
    const sess: unknown = JSON.parse(body);
    return sess !== null && typeof sess === "object" && "cookie" in sess ? (sess as SessionData) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The session without its cookie, which is how `express-session` itself decides whether a session changed: it moves
 * `cookie.expires` on every response, so comparing with the cookie in would make every unchanged save a write.
 */
function dataOf(sess: SessionData): string {
  const { cookie: _cookie, ...data } = sess;
  return JSON.stringify(data);
}

/**
 * `missing`: the key is gone — destroyed, regenerated away or expired. `conflict`: another write, or another
 * incarnation, got there first. `exists`: a new session's id was already taken, which a generated id never should be.
 */
export type SessionWriteRefusal = "missing" | "conflict" | "exists";

interface RecordVersion {
  inc: string;
  rev: string;
  /** What was last read or written at this revision, as `dataOf` puts it, so a save of it unchanged writes nothing. */
  data: string;
}

/** The one command this store needs, so any node-redis client shape satisfies it. */
export interface SessionRedis {
  eval(script: string, options: { keys: string[]; arguments: string[] }): Promise<unknown>;
}

export interface GuardedSessionStoreOptions {
  client: SessionRedis;
  prefix: string;
  /** Seconds the key lives from each write, as `sessionStoreTtl` computes. */
  ttl: (sess: SessionData) => number;
}
