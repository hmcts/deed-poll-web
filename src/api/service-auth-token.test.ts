/**
 * The token provider against a real `service-auth-provider-api` stand-in, over real HTTP.
 *
 * Not against a stubbed `fetch`, matching the adapter's own tests: the behaviours worth proving here
 * are a timeout that really fires, a lease that is really refused, and — the one a stub would define
 * away entirely — several concurrent callers sharing a single lease.
 */
import { createServer, type Server } from "node:http";
import { describe, expect, it, vi } from "vitest";
import { createServiceAuthTokenProvider, readServiceAuthConfig } from "./service-auth-token.js";

/** Valid base32, so `otpauth` accepts it. Not a real secret. */
const SECRET = "JBSWY3DPEHPK3PXP";

const ENV = { S2S_URL: "http://localhost:4502", S2S_MICROSERVICE: "deed_poll_web", S2S_SECRET: SECRET };

describe("readServiceAuthConfig", () => {
  it("should answer null when S2S is not configured at all, which is local development", () => {
    expect(readServiceAuthConfig({})).toBeNull();
  });

  it("should return the configuration when all three values are present", () => {
    expect(readServiceAuthConfig({ ...ENV })).toEqual({
      url: "http://localhost:4502",
      microservice: "deed_poll_web",
      secret: SECRET,
      timeoutMs: 5000
    });
  });

  it("should throw naming the missing variables when only some are set", () => {
    // Partial configuration is a deployment mistake. Tolerating it would send every call out
    // unauthenticated and present as the API rejecting the applicant.
    expect(() => readServiceAuthConfig({ S2S_URL: ENV.S2S_URL })).toThrow(/missing: S2S_MICROSERVICE, S2S_SECRET/);
  });

  it("should throw when the URL is not a URL", () => {
    expect(() => readServiceAuthConfig({ ...ENV, S2S_URL: "rpe-service-auth-provider" })).toThrow(/S2S_URL is not a URL/);
  });

  it("should throw when the URL is neither http nor https", () => {
    expect(() => readServiceAuthConfig({ ...ENV, S2S_URL: "ftp://example.internal" })).toThrow(/must be an http or https URL/);
  });

  it("should accept a cluster-internal http URL, because that is what every CFT environment uses", () => {
    const config = readServiceAuthConfig({ ...ENV, S2S_URL: "http://rpe-service-auth-provider-aat.service.core-compute-aat.internal" });

    expect(config?.url).toBe("http://rpe-service-auth-provider-aat.service.core-compute-aat.internal");
  });

  it("should throw when the microservice name is hyphenated rather than snake_case", () => {
    expect(() => readServiceAuthConfig({ ...ENV, S2S_MICROSERVICE: "deed-poll-web" })).toThrow(/lower snake_case/);
  });

  it("should throw when the secret is not base32, without naming the secret", () => {
    const bad = () => readServiceAuthConfig({ ...ENV, S2S_SECRET: "not base32!" });

    expect(bad).toThrow(/S2S_SECRET is not a usable base32 secret/);
    expect(bad).not.toThrow(/not base32!/);
  });

  it("should tolerate the trailing newline a vault secret arrives with", () => {
    // Otherwise the newline joins the base32, the one-time password is wrong, and S2S answers 403 —
    // which reads as an unregistered microservice rather than a malformed secret.
    expect(readServiceAuthConfig({ ...ENV, S2S_SECRET: `${SECRET}\n` })?.secret).toBe(SECRET);
  });

  it("should honour an explicit timeout and ignore an unusable one", () => {
    expect(readServiceAuthConfig({ ...ENV, S2S_TIMEOUT_MS: "1500" })?.timeoutMs).toBe(1500);
    expect(readServiceAuthConfig({ ...ENV, S2S_TIMEOUT_MS: "soon" })?.timeoutMs).toBe(5000);
    expect(readServiceAuthConfig({ ...ENV, S2S_TIMEOUT_MS: "-1" })?.timeoutMs).toBe(5000);
  });
});

describe("createServiceAuthTokenProvider", () => {
  it.each(["", "/", "///", "/".repeat(20000)])("should lease a token with trailing URL slashes (%#)", async (suffix) => {
    const leases: { path: string; body: unknown }[] = [];
    const s2s = await listen(leaseServer(jwt({ exp: secondsFromNow(3600) }), leases));

    try {
      const result = await createServiceAuthTokenProvider(config(`${s2s.url}${suffix}`))();

      expect(result.ok).toBe(true);
      expect(leases).toHaveLength(1);
      expect(leases[0]?.path).toBe("/lease");
      expect(leases[0]?.body).toEqual({ microservice: "deed_poll_web", oneTimePassword: expect.stringMatching(/^\d{6}$/) });
    } finally {
      await s2s.close();
    }
  });

  it("should reuse a cached token rather than leasing per call", async () => {
    const leases: { path: string; body: unknown }[] = [];
    const s2s = await listen(leaseServer(jwt({ exp: secondsFromNow(3600) }), leases));

    try {
      const getServiceToken = createServiceAuthTokenProvider(config(s2s.url));

      const first = await getServiceToken();
      const second = await getServiceToken();

      expect(first).toEqual(second);
      expect(leases).toHaveLength(1);
    } finally {
      await s2s.close();
    }
  });

  it("should collapse concurrent callers onto a single lease", async () => {
    // The failure this prevents: one page makes three API calls, a cold cache leases three times, and
    // a pod restart under load leases once per request until S2S rate-limits the service out.
    const leases: { path: string; body: unknown }[] = [];
    const s2s = await listen(leaseServer(jwt({ exp: secondsFromNow(3600) }), leases));

    try {
      const getServiceToken = createServiceAuthTokenProvider(config(s2s.url));

      const results = await Promise.all([getServiceToken(), getServiceToken(), getServiceToken()]);

      expect(leases).toHaveLength(1);
      expect(new Set(results.map((result) => (result.ok ? result.token : "failed"))).size).toBe(1);
    } finally {
      await s2s.close();
    }
  });

  it("should re-lease a token that is within the expiry margin rather than serving it twice", async () => {
    // Ten seconds of life left is inside the one-minute margin, so it must not be cached: the API
    // would otherwise be handed a token that expires while the request is in flight.
    const leases: { path: string; body: unknown }[] = [];
    const s2s = await listen(leaseServer(jwt({ exp: secondsFromNow(10) }), leases));

    try {
      const getServiceToken = createServiceAuthTokenProvider(config(s2s.url));

      await getServiceToken();
      await getServiceToken();

      expect(leases).toHaveLength(2);
    } finally {
      await s2s.close();
    }
  });

  it("should still cache a token whose expiry it cannot read", async () => {
    const leases: { path: string; body: unknown }[] = [];
    const s2s = await listen(leaseServer("header.not-json.signature", leases));

    try {
      const getServiceToken = createServiceAuthTokenProvider(config(s2s.url));

      const result = await getServiceToken();
      await getServiceToken();

      expect(result.ok).toBe(true);
      // Falls back to the assumed lifetime. Treating an unreadable expiry as "expired" would lease on
      // every single call, which is the same stampede by another route.
      expect(leases).toHaveLength(1);
    } finally {
      await s2s.close();
    }
  });

  it("should report auth with the status when S2S refuses the lease", async () => {
    const s2s = await listen(
      createServer((_req, res) => {
        res.writeHead(403, { "content-type": "text/plain" });
        res.end("Forbidden");
      })
    );

    try {
      const result = await createServiceAuthTokenProvider(config(s2s.url), silentLogger())();

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.kind).toBe("auth");
      expect(result.error.status).toBe(403);
      expect(result.error.message).toContain("refused a lease for deed_poll_web");
    } finally {
      await s2s.close();
    }
  });

  it("should report auth rather than throwing when S2S never answers", async () => {
    const silent = await listen(createServer(() => {}));

    try {
      const result = await createServiceAuthTokenProvider({ ...config(silent.url), timeoutMs: 50 }, silentLogger())();

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.kind).toBe("auth");
      expect(result.error.message).toContain("in time");
    } finally {
      await silent.close();
    }
  });

  it("should report auth when S2S cannot be reached at all", async () => {
    // Port 1 is privileged and nothing is listening: a refused connection rather than a status.
    const result = await createServiceAuthTokenProvider(config("http://localhost:1"), silentLogger())();

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe("auth");
    expect(result.error.status).toBeUndefined();
  });

  it("should report auth when the lease body is not a token", async () => {
    // A proxy's HTML, or an empty 200. Passing it on would put it in a header and earn a 401 from the
    // API, pointing an investigation at the wrong service.
    const s2s = await listen(leaseServer("<html><body>Gateway</body></html>", []));

    try {
      const result = await createServiceAuthTokenProvider(config(s2s.url), silentLogger())();

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.kind).toBe("auth");
      expect(result.error.message).toContain("not a token");
    } finally {
      await s2s.close();
    }
  });

  it("should retry after a failure rather than caching it", async () => {
    let calls = 0;
    const token = jwt({ exp: secondsFromNow(3600) });
    const s2s = await listen(
      createServer((_req, res) => {
        calls += 1;
        if (calls === 1) {
          res.writeHead(503, { "content-type": "text/plain" });
          res.end("Service Unavailable");
          return;
        }

        res.writeHead(200, { "content-type": "text/plain" });
        res.end(token);
      })
    );

    try {
      const getServiceToken = createServiceAuthTokenProvider(config(s2s.url), silentLogger());

      const failed = await getServiceToken();
      const succeeded = await getServiceToken();

      expect(failed.ok).toBe(false);
      expect(succeeded).toEqual({ ok: true, token });
    } finally {
      await s2s.close();
    }
  });

  it("should log a lease failure once, carrying no secret and no token", async () => {
    const logger = { error: vi.fn() };
    const s2s = await listen(
      createServer((_req, res) => {
        res.writeHead(403, { "content-type": "text/plain" });
        res.end("Forbidden");
      })
    );

    try {
      await createServiceAuthTokenProvider(config(s2s.url), logger)();

      expect(logger.error).toHaveBeenCalledTimes(1);
      const logged = String(logger.error.mock.calls[0]?.[0]);
      expect(logged).toContain("deed_poll_web");
      expect(logged).toContain("403");
      expect(logged).not.toContain(SECRET);
    } finally {
      await s2s.close();
    }
  });

  // The path Fortify DCD032D4 traced (line 170 to the log at line 141): an undecodable secret is refused before
  // any lease, and the line logged names the variable, never its value.
  it("should log an unusable secret by its variable name, not its value, without contacting S2S", async () => {
    const logger = { error: vi.fn() };
    const leases: { path: string; body: unknown }[] = [];
    const s2s = await listen(leaseServer(jwt({ exp: secondsFromNow(3600) }), leases));
    const unusable = "not base32!";

    try {
      const result = await createServiceAuthTokenProvider({ ...config(s2s.url), secret: unusable }, logger)();

      expect(result.ok).toBe(false);
      expect(leases).toEqual([]);
      expect(logger.error).toHaveBeenCalledTimes(1);
      const logged = String(logger.error.mock.calls[0]?.[0]);
      expect(logged).toContain("S2S_SECRET is not a usable base32 secret");
      expect(logged).toContain("deed_poll_web");
      expect(logged).not.toContain(unusable);
    } finally {
      await s2s.close();
    }
  });

  it("should not log anything when a lease succeeds", async () => {
    const logger = { error: vi.fn() };
    const s2s = await listen(leaseServer(jwt({ exp: secondsFromNow(3600) }), []));

    try {
      const result = await createServiceAuthTokenProvider(config(s2s.url), logger)();

      expect(result.ok).toBe(true);
      // A token in a log is a token in a log aggregator, for as long as the retention lasts.
      expect(logger.error).not.toHaveBeenCalled();
    } finally {
      await s2s.close();
    }
  });
});

function config(url: string) {
  return { url, microservice: "deed_poll_web", secret: SECRET, timeoutMs: 2000 };
}

/** Answers every request with `token` as text/plain, as `/lease` does, recording what it was sent. */
function leaseServer(token: string, leases: { path: string; body: unknown }[]): Server {
  return createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      leases.push({ path: req.url ?? "", body: parseOrNull(raw) });
      res.writeHead(200, { "content-type": "text/plain" });
      res.end(token);
    });
  });
}

function parseOrNull(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** A token shaped like S2S's, carrying only the claim the provider reads. */
function jwt(claims: Record<string, unknown>): string {
  const payload = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");

  return `header.${payload}.signature`;
}

function secondsFromNow(seconds: number): number {
  return Math.floor(Date.now() / 1_000) + seconds;
}

/** For the cases where a failure is the expected outcome and its log line is not what is under test. */
function silentLogger() {
  return { error: () => {} };
}

async function listen(server: Server): Promise<{ url: string; close: () => Promise<void> }> {
  await new Promise<void>((resolve) => server.listen(0, () => resolve()));
  const address = server.address();
  const port = address && typeof address === "object" ? address.port : 0;

  return {
    url: `http://localhost:${port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        // A hung request holds the socket open, so close what is still connected too.
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      })
  };
}
