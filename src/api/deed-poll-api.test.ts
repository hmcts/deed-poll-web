import { afterEach, describe, expect, it } from "vitest";
import { apiConfig } from "./deed-poll-api.js";
import { logApiFailure } from "./log-api-failure.js";

const ENV = { ...process.env };

describe("apiConfig", () => {
  afterEach(() => {
    process.env = { ...ENV };
  });

  it("should point at the mock API when nothing is configured, so yarn dev works unaided", () => {
    delete process.env.DEED_POLL_API_URL;

    expect(apiConfig().baseUrl).toBe("http://localhost:3200");
  });

  it("should use the configured base URL", () => {
    process.env.DEED_POLL_API_URL = "https://deed-poll-api.aat.platform.hmcts.net";

    expect(apiConfig().baseUrl).toBe("https://deed-poll-api.aat.platform.hmcts.net");
  });

  it("should read the environment on every call, not once at import", () => {
    process.env.DEED_POLL_API_URL = "http://first.test";
    apiConfig();
    process.env.DEED_POLL_API_URL = "http://second.test";

    // The cluster's secrets are mounted into the environment after startup begins, so a value captured
    // at import time can be the one that was missing rather than the one that arrived.
    expect(apiConfig().baseUrl).toBe("http://second.test");
  });

  it("should log every failed call, so a contract break is not a silent outage", () => {
    expect(apiConfig().onFailure).toBe(logApiFailure);
  });

  it("should take a timeout override", () => {
    process.env.DEED_POLL_API_TIMEOUT_MS = "2500";

    expect(apiConfig().timeoutMs).toBe(2500);
  });

  it("should ignore an unusable timeout rather than passing NaN to AbortSignal.timeout", () => {
    for (const value of ["", "soon", "-1", "0"]) {
      process.env.DEED_POLL_API_TIMEOUT_MS = value;

      expect(apiConfig().timeoutMs).toBeUndefined();
    }
  });
});
