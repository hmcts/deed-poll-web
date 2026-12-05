/**
 * `openid-client` runs for real against a discovery document this file serves, so the authorization URL, the S256
 * challenge and `state` are the library's. Only `authorizationCodeGrant` and `fetchUserInfo` are stubbed, because
 * answering them would mean signing real tokens: what `completeLogin` adds is the glue around them.
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import * as client from "openid-client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { beginLogin, callbackUrl, completeLogin, describeIdamError, endSessionUrl, idamConfiguration, resetIdamDiscovery } from "./idam.js";
import type { IdamSettings } from "./idam-settings.js";

vi.mock("openid-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("openid-client")>()),
  authorizationCodeGrant: vi.fn(),
  fetchUserInfo: vi.fn()
}));

/** `DISCOVERY_RETRY_COOLDOWN_MS` in `idam.ts`, restated so the module keeps its own policy. */
const COOLDOWN_MS = 5_000;
const FLOW = { codeVerifier: "verifier", state: "expected-state", returnTo: "/journeytype" };

let server: Server;
let settings: IdamSettings;
let discoveryCalls = 0;
let discoveryFails = false;

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url !== "/o/.well-known/openid-configuration") {
      res.writeHead(404).end();
      return;
    }
    discoveryCalls += 1;
    if (discoveryFails) {
      res.writeHead(503).end();
      return;
    }
    const base = settings.issuerUrl.replace(/\/o$/, "");
    res.writeHead(200, { "content-type": "application/json" }).end(
      JSON.stringify({
        issuer: settings.issuerUrl,
        authorization_endpoint: `${base}/o/authorize`,
        token_endpoint: `${base}/o/token`,
        userinfo_endpoint: `${base}/o/userinfo`,
        jwks_uri: `${base}/o/jwks`,
        end_session_endpoint: `${base}/o/endSession`,
        response_types_supported: ["code"]
      })
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  settings = {
    issuerUrl: `http://127.0.0.1:${port}/o`,
    clientId: "deed-poll-web",
    clientSecret: "not-a-real-secret",
    redirectUri: "http://localhost:3000/oauth2/callback"
  };
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  vi.clearAllMocks();
  resetIdamDiscovery();
  discoveryCalls = 0;
  discoveryFails = false;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("beginLogin", () => {
  it("should send the browser to IDAM's authorize endpoint with PKCE, state and this client", async () => {
    const { authorizationUrl, flow } = await beginLogin(settings, "/journeytype", "en");

    const url = new URL(authorizationUrl);
    expect(url.pathname).toBe("/o/authorize");
    expect(url.searchParams.get("client_id")).toBe("deed-poll-web");
    expect(url.searchParams.get("redirect_uri")).toBe(settings.redirectUri);
    expect(url.searchParams.get("scope")).toBe("openid profile roles");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).toBe(await client.calculatePKCECodeChallenge(flow.codeVerifier));
    expect(url.searchParams.get("state")).toBe(flow.state);
    expect(flow.returnTo).toBe("/journeytype");
  });

  it("should never send the PKCE verifier to IDAM", async () => {
    const { authorizationUrl, flow } = await beginLogin(settings, "/journeytype", "en");

    expect(authorizationUrl).not.toContain(flow.codeVerifier);
  });

  it.each([
    ["cy", "cy"],
    ["en", "en"],
    ["fr", "en"],
    [undefined, "en"]
  ])("should ask IDAM for its pages in %s as %s", async (locale, expected) => {
    const { authorizationUrl } = await beginLogin(settings, "/journeytype", locale);

    expect(new URL(authorizationUrl).searchParams.get("ui_locales")).toBe(expected);
  });

  it("should mark the state of a restarted sign-in, and only that one", async () => {
    const restarted = await beginLogin(settings, "/journeytype", "en", true);
    const first = await beginLogin(settings, "/journeytype", "en");

    expect(restarted.flow.state.endsWith(".1")).toBe(true);
    expect(first.flow.state.endsWith(".1")).toBe(false);
  });

  it("should start a fresh state and verifier for every sign-in", async () => {
    const first = await beginLogin(settings, "/journeytype", "en");
    const second = await beginLogin(settings, "/journeytype", "en");

    expect(second.flow.state).not.toBe(first.flow.state);
    expect(second.flow.codeVerifier).not.toBe(first.flow.codeVerifier);
  });
});

describe("idamConfiguration", () => {
  it("should discover once and share the answer", async () => {
    await beginLogin(settings, "/", "en");
    await beginLogin(settings, "/", "en");

    expect(discoveryCalls).toBe(1);
  });

  it("should hold off rediscovery for the cooldown after a failure, then try again", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    discoveryFails = true;
    await expect(idamConfiguration(settings)).rejects.toThrow();

    discoveryFails = false;
    await expect(idamConfiguration(settings)).rejects.toThrow(/held off/);
    expect(discoveryCalls).toBe(1);

    vi.setSystemTime(Date.now() + COOLDOWN_MS);
    await expect(idamConfiguration(settings)).resolves.toBeDefined();
    expect(discoveryCalls).toBe(2);
  });
});

describe("completeLogin", () => {
  it("should identify the citizen by uid from userinfo, with the tokens and their expiry", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.UTC(2026, 11, 2, 9, 0, 0));
    mockTokens({ sub: "citizen@example.com", expiresIn: 28_800 });
    vi.mocked(client.fetchUserInfo).mockResolvedValue({ sub: "citizen@example.com", uid: "uid-123", roles: ["citizen"] });

    const citizen = await completeLogin(settings, FLOW, new URL(`${settings.redirectUri}?code=c&state=expected-state`));

    expect(citizen).toEqual({
      uid: "uid-123",
      roles: ["citizen"],
      accessToken: "access-token",
      idToken: "id-token",
      expiresAt: Date.UTC(2026, 11, 2, 9, 0, 0) / 1000 + 28_800
    });
  });

  it("should read the expiry from the access token's exp when IDAM omits expires_in", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.UTC(2026, 11, 2, 9, 0, 0));
    const exp = Date.UTC(2026, 11, 2, 9, 5, 0) / 1000;
    const jwt = `h.${Buffer.from(JSON.stringify({ exp })).toString("base64url")}.s`;
    mockTokens({ sub: "citizen@example.com", expiresIn: null, accessToken: jwt });
    vi.mocked(client.fetchUserInfo).mockResolvedValue({ sub: "citizen@example.com", uid: "uid-123", roles: [] });

    const citizen = await completeLogin(settings, FLOW, new URL(`${settings.redirectUri}?code=c&state=expected-state`));

    expect(citizen.expiresAt).toBe(exp);
  });

  it("should refuse sign-in when neither expires_in nor the token's exp gives an expiry", async () => {
    mockTokens({ sub: "citizen@example.com", expiresIn: null });
    vi.mocked(client.fetchUserInfo).mockResolvedValue({ sub: "citizen@example.com", uid: "uid-123", roles: [] });

    await expect(completeLogin(settings, FLOW, new URL(`${settings.redirectUri}?code=c&state=expected-state`))).rejects.toThrow("no access token expiry");
  });

  it("should check the code against this session's state and PKCE verifier", async () => {
    mockTokens({ sub: "s" });
    vi.mocked(client.fetchUserInfo).mockResolvedValue({ sub: "s", uid: "uid-123" });

    await completeLogin(settings, FLOW, new URL(`${settings.redirectUri}?code=c&state=expected-state`));

    expect(client.authorizationCodeGrant).toHaveBeenCalledWith(expect.anything(), expect.any(URL), {
      pkceCodeVerifier: "verifier",
      expectedState: "expected-state"
    });
    expect(client.fetchUserInfo).toHaveBeenCalledWith(expect.anything(), "access-token", "s");
  });

  it("should refuse a citizen userinfo gives no uid", async () => {
    mockTokens({ sub: "s" });
    vi.mocked(client.fetchUserInfo).mockResolvedValue({ sub: "s", uid: " " });

    await expect(completeLogin(settings, FLOW, new URL(settings.redirectUri))).rejects.toThrow(/no uid/);
  });

  it("should refuse a token response with no ID token subject", async () => {
    mockTokens({ sub: undefined });

    await expect(completeLogin(settings, FLOW, new URL(settings.redirectUri))).rejects.toThrow(/no ID token subject/);
    expect(client.fetchUserInfo).not.toHaveBeenCalled();
  });

  it("should keep only string roles, and none when userinfo lists none", async () => {
    mockTokens({ sub: "s" });
    vi.mocked(client.fetchUserInfo).mockResolvedValueOnce({ sub: "s", uid: "u", roles: ["citizen", 7] as unknown as string[] });
    vi.mocked(client.fetchUserInfo).mockResolvedValueOnce({ sub: "s", uid: "u" });

    expect((await completeLogin(settings, FLOW, new URL(settings.redirectUri))).roles).toEqual(["citizen"]);
    expect((await completeLogin(settings, FLOW, new URL(settings.redirectUri))).roles).toEqual([]);
  });
});

describe("endSessionUrl", () => {
  it("should name the IDAM session to end and the registered page to come back to", async () => {
    const url = new URL((await endSessionUrl(settings, "id-token", "/signed-out")) ?? "");

    expect(url.pathname).toBe("/o/endSession");
    expect(url.searchParams.get("id_token_hint")).toBe("id-token");
    expect(url.searchParams.get("post_logout_redirect_uri")).toBe("http://localhost:3000/signed-out");
  });

  it("should answer nothing, rather than throw, when IDAM cannot be discovered", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    discoveryFails = true;

    await expect(endSessionUrl(settings, "id-token", "/signed-out")).resolves.toBeUndefined();
    warn.mockRestore();
  });
});

describe("callbackUrl", () => {
  it("should take the query from the request and everything else from the configured redirect", () => {
    const url = callbackUrl({ ...settings, redirectUri: "https://deed-poll-web.aat.platform.hmcts.net/oauth2/callback" }, "/oauth2/callback?code=c&state=s");

    expect(url.href).toBe("https://deed-poll-web.aat.platform.hmcts.net/oauth2/callback?code=c&state=s");
  });
});

describe("describeIdamError", () => {
  it("should keep IDAM's code and status but not its description", () => {
    const error = Object.assign(new Error("server responded with an error"), {
      error: "invalid_grant",
      error_description: "user someone@example.com",
      status: 400
    });

    expect(describeIdamError(error)).toEqual({ name: "Error", message: "server responded with an error", error: "invalid_grant", status: 400 });
  });

  it("should not echo something thrown that is not an error", () => {
    expect(describeIdamError("someone@example.com")).toBe("non-error thrown");
  });
});

function mockTokens({
  sub,
  expiresIn: expiresInput = 3600,
  accessToken = "access-token"
}: {
  sub: string | undefined;
  expiresIn?: number | null;
  accessToken?: string;
}): void {
  vi.mocked(client.authorizationCodeGrant).mockResolvedValue({
    access_token: accessToken,
    id_token: "id-token",
    token_type: "bearer",
    claims: () => (sub === undefined ? undefined : { sub, iss: "i", aud: "a", iat: 0, exp: 0 }),
    expiresIn: () => (expiresInput === null ? undefined : expiresInput)
  } as unknown as Awaited<ReturnType<typeof client.authorizationCodeGrant>>);
}
