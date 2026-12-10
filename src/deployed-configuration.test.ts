import { describe, expect, it } from "vitest";
import { assertDeployedConfiguration } from "./deployed-configuration.js";

/** Valid base32, so the S2S secret passes its own validation. Not a real secret. */
const SECRET = "JBSWY3DPEHPK3PXP";

const DEPLOYED = {
  NODE_ENV: "production",
  DEED_POLL_API_URL: "http://deed-poll-api-aat.service.core-compute-aat.internal",
  S2S_URL: "http://rpe-service-auth-provider-aat.service.core-compute-aat.internal",
  S2S_MICROSERVICE: "deed_poll_web",
  S2S_SECRET: SECRET,
  WEB_PUBLIC_URL: "https://deed-poll-web-staging.aat.platform.hmcts.net",
  IDAM_ISSUER_URL: "https://hmcts-access.aat.platform.hmcts.net/o",
  IDAM_CLIENT_ID: "deed-poll-web",
  IDAM_CLIENT_SECRET: "not-a-real-client-secret",
  IDAM_REDIRECT_URI: "https://deed-poll-web-staging.aat.platform.hmcts.net/oauth2/callback"
};

describe("assertDeployedConfiguration", () => {
  it("should accept a correctly configured deployed pod", () => {
    expect(() => assertDeployedConfiguration({ ...DEPLOYED })).not.toThrow();
  });

  it("should check nothing outside production, so local development needs no S2S at all", () => {
    // `yarn dev` runs against the in-memory mock, which enforces no header.
    expect(() => assertDeployedConfiguration({})).not.toThrow();
    expect(() => assertDeployedConfiguration({ NODE_ENV: "development" })).not.toThrow();
  });

  it("should refuse to start when the API URL still points at the local mock", () => {
    // The default in `src/api/deed-poll-api.ts`. A deployed pod carrying it talks to nothing, and every
    // page reports the service unavailable — which reads as an outage rather than as a chart mistake.
    expect(() => assertDeployedConfiguration({ ...DEPLOYED, DEED_POLL_API_URL: "http://localhost:3200" })).toThrow(/local mock/);
  });

  it("should refuse to start when the API URL is missing entirely", () => {
    expect(() => assertDeployedConfiguration({ ...DEPLOYED, DEED_POLL_API_URL: "" })).toThrow(/DEED_POLL_API_URL is not set/);
  });

  it("should refuse to start when S2S is not configured", () => {
    const { S2S_URL, S2S_MICROSERVICE, S2S_SECRET, ...withoutS2s } = DEPLOYED;

    expect(() => assertDeployedConfiguration(withoutS2s)).toThrow(/S2S is not configured/);
  });

  it("should refuse to start when S2S is only half configured, naming what is missing", () => {
    // Half-configured is worse than absent: it looks deliberate. `readServiceAuthConfig` throws, and this
    // reports its message rather than a generic one.
    expect(() => assertDeployedConfiguration({ ...DEPLOYED, S2S_SECRET: "" })).toThrow(/S2S_SECRET/);
  });

  it("should refuse to start when the S2S secret is not usable base32, without echoing it", () => {
    const failing = () => assertDeployedConfiguration({ ...DEPLOYED, S2S_SECRET: "not base32!" });

    expect(failing).toThrow(/base32/);
    expect(failing).not.toThrow(/not base32!/);
  });

  it("should refuse to start when the public URL is not https", () => {
    // The return URL is handed to GOV.UK Pay, which will not accept an http destination.
    expect(() => assertDeployedConfiguration({ ...DEPLOYED, WEB_PUBLIC_URL: "http://deed-poll-web.aat.platform.hmcts.net" })).toThrow(/must be https/);
  });

  it("should refuse to start when the public URL is unset, so no request header can decide it", () => {
    expect(() => assertDeployedConfiguration({ ...DEPLOYED, WEB_PUBLIC_URL: "" })).toThrow(/WEB_PUBLIC_URL is not set/);
  });

  it("should refuse to start without the IDAM client secret, so no sign-in fails at the code exchange", () => {
    expect(() => assertDeployedConfiguration({ ...DEPLOYED, IDAM_CLIENT_SECRET: "" })).toThrow(/IDAM_CLIENT_SECRET is not set/);
  });

  it("should refuse to start with the local IDAM redirect, which IDAM would reject after sign-in", () => {
    expect(() => assertDeployedConfiguration({ ...DEPLOYED, IDAM_REDIRECT_URI: "http://localhost:3000/oauth2/callback" })).toThrow(
      /IDAM_REDIRECT_URI must be an https address/
    );
  });

  it("should report every problem at once rather than one restart at a time", () => {
    // A deploy that reveals three missing variables one pod restart at a time costs three deploys to
    // diagnose, and each one takes about twenty minutes.
    const message = messageFrom({ NODE_ENV: "production" });

    expect(message).toContain("DEED_POLL_API_URL");
    expect(message).toContain("S2S is not configured");
    expect(message).toContain("WEB_PUBLIC_URL");
    expect(message).toContain("IDAM_ISSUER_URL");
    expect(message).toContain("IDAM_CLIENT_SECRET");
  });

  it("should not mention PAYMENT_REDIRECT_ORIGINS, which cannot be a startup gate yet", () => {
    // Plan 01 decision 11 wants absent origins to fail startup. They cannot: production deliberately sets none
    // until a live GOV.UK Pay key exists, so gating on them would refuse to boot the whole service to protect a
    // payment leg that cannot work. `payment-origins.ts` refuses every hand-over instead.
    expect(messageFrom({ NODE_ENV: "production" })).not.toContain("PAYMENT_REDIRECT_ORIGINS");
  });

  it("should not put a secret in the message it throws", () => {
    // The message reaches the pod's logs and the deploy output.
    const message = messageFrom({ ...DEPLOYED, WEB_PUBLIC_URL: "", IDAM_REDIRECT_URI: "" });

    expect(message).not.toContain(SECRET);
    expect(message).not.toContain(DEPLOYED.IDAM_CLIENT_SECRET);
  });
});

/** The thrown message, for the assertions that read it rather than matching it. */
function messageFrom(env: NodeJS.ProcessEnv): string {
  try {
    assertDeployedConfiguration(env);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }

  throw new Error("expected assertDeployedConfiguration to throw");
}
