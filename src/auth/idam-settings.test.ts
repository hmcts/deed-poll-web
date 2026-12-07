import { describe, expect, it } from "vitest";
import { IDAM_SCOPE, idamConfigurationProblems, readIdamSettings } from "./idam-settings.js";

/** Not a real secret. */
const SECRET = "not-a-real-client-secret";

const DEPLOYED = {
  IDAM_ISSUER_URL: "https://hmcts-access.aat.platform.hmcts.net/o",
  IDAM_CLIENT_ID: "deed-poll-web",
  IDAM_CLIENT_SECRET: SECRET,
  IDAM_REDIRECT_URI: "https://deed-poll-web.aat.platform.hmcts.net/oauth2/callback"
};

describe("readIdamSettings", () => {
  it("should read every setting from the environment", () => {
    const settings = readIdamSettings({ ...DEPLOYED });

    expect(settings).toEqual({
      issuerUrl: DEPLOYED.IDAM_ISSUER_URL,
      clientId: "deed-poll-web",
      clientSecret: SECRET,
      redirectUri: DEPLOYED.IDAM_REDIRECT_URI
    });
  });

  it("should trim the trailing newline a vault secret often arrives with", () => {
    const settings = readIdamSettings({ ...DEPLOYED, IDAM_CLIENT_SECRET: `${SECRET}\n` });

    expect(settings.clientSecret).toBe(SECRET);
  });

  it("should fall back to the local IDAM simulator when nothing is set", () => {
    const settings = readIdamSettings({});

    expect(settings).toEqual({
      issuerUrl: "http://localhost:5556/o",
      clientId: "deed-poll-web",
      clientSecret: "",
      redirectUri: "http://localhost:3000/oauth2/callback"
    });
  });

  it("should not ask for offline_access, because the session ends with the access token", () => {
    expect(IDAM_SCOPE.split(" ")).toEqual(["openid", "profile", "roles"]);
  });
});

describe("idamConfigurationProblems", () => {
  it("should find nothing wrong with a correctly configured pod", () => {
    expect(idamConfigurationProblems({ ...DEPLOYED })).toEqual([]);
  });

  it("should name every missing setting at once", () => {
    const problems = idamConfigurationProblems({}).join("\n");

    expect(problems).toContain("IDAM_ISSUER_URL is not set");
    expect(problems).toContain("IDAM_CLIENT_ID is not set");
    expect(problems).toContain("IDAM_CLIENT_SECRET is not set");
    expect(problems).toContain("IDAM_REDIRECT_URI is not set");
  });

  it("should treat a whitespace-only secret as missing", () => {
    expect(idamConfigurationProblems({ ...DEPLOYED, IDAM_CLIENT_SECRET: " \n" }).join("\n")).toContain("IDAM_CLIENT_SECRET is not set");
  });

  it("should refuse an issuer that is not https", () => {
    expect(idamConfigurationProblems({ ...DEPLOYED, IDAM_ISSUER_URL: "http://localhost:5556/o" }).join("\n")).toContain("IDAM_ISSUER_URL must be https");
  });

  it.each([
    ["the local default", "http://localhost:3000/oauth2/callback"],
    ["https on localhost", "https://localhost/oauth2/callback"],
    ["http on the real host", "http://deed-poll-web.aat.platform.hmcts.net/oauth2/callback"],
    ["the wrong path", "https://deed-poll-web.aat.platform.hmcts.net/callback"],
    ["not a URL", "deed-poll-web.aat.platform.hmcts.net"]
  ])("should refuse a redirect URI that IDAM would not accept: %s", (_case, redirect) => {
    expect(idamConfigurationProblems({ ...DEPLOYED, IDAM_REDIRECT_URI: redirect }).join("\n")).toContain("IDAM_REDIRECT_URI must be an https address");
  });

  it("should never put the client secret in a problem", () => {
    expect(idamConfigurationProblems({ ...DEPLOYED, IDAM_REDIRECT_URI: "" }).join("\n")).not.toContain(SECRET);
  });
});
