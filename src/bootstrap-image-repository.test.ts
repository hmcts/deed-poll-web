import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SCRIPT = fileURLToPath(new URL("../scripts/bootstrap-image-repository.sh", import.meta.url));
// Execute the real shell script with only this Azure CLI double on PATH: no live registry calls.
const AZ_STUB = `#!/bin/sh
printf '%s\\n' "$AZURE_CONFIG_DIR" "$*" >> "$BOOTSTRAP_CALLS"
if [ "$1 $2 $3" = "acr repository list" ]; then
  if [ -n "$BOOTSTRAP_LIST_ERROR" ]; then
    printf '%s\\n' "$BOOTSTRAP_LIST_ERROR" >&2
    exit 42
  fi
  printf '%s\\n' "$BOOTSTRAP_LIST_RESULT"
elif [ "$1 $2" = "acr import" ]; then
  exit "$BOOTSTRAP_IMPORT_STATUS"
else
  exit 99
fi
`;

describe("image repository bootstrap", () => {
  it("uses the logged-in subscription even when deployment targets AAT, without importing an existing repository", () => {
    const result = bootstrap();

    expect(result.status, result.stderr).toBe(0);
    expect(result.calls).toEqual([
      "/opt/jenkins/.azure-nonprod",
      "acr repository list --name registry --subscription registry-sub --query contains(@, 'deed-poll/web') --output json"
    ]);
  });

  it("imports only when a successful query confirms absence, using the same login and team registry for both calls", () => {
    const result = bootstrap({ BOOTSTRAP_LIST_RESULT: "false", TEAM_CONTAINER_REGISTRY: "teamregistry" });

    expect(result.status, result.stderr).toBe(0);
    expect(result.calls).toEqual([
      "/opt/jenkins/.azure-nonprod",
      "acr repository list --name teamregistry --subscription registry-sub --query contains(@, 'deed-poll/web') --output json",
      "/opt/jenkins/.azure-nonprod",
      "acr import --force --name teamregistry --resource-group registry-rg --subscription registry-sub --source hmctsprod.azurecr.io/base/node:22-alpine --image deed-poll/web:bootstrap"
    ]);
  });

  it.each(["Please run 'az login' to setup account.", "AuthorizationFailed", "Connection timed out"])(
    "preserves the query failure without importing: %s",
    (message) => {
      const result = bootstrap({ BOOTSTRAP_LIST_ERROR: message });

      expect(result.status).toBe(42);
      expect(result.stderr).toContain(message);
      expect(result.calls).toHaveLength(2);
      expect(result.calls.join("\n")).not.toContain("acr import");
    }
  );

  it.each(["", "null", "unexpected"])("rejects unexpected successful output without importing: %j", (output) => {
    const result = bootstrap({ BOOTSTRAP_LIST_RESULT: output });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Unexpected response");
    expect(result.calls).toHaveLength(2);
  });

  it("propagates an import failure", () => {
    const result = bootstrap({ BOOTSTRAP_LIST_RESULT: "false", BOOTSTRAP_IMPORT_STATUS: "37" });

    expect(result.status).toBe(37);
    expect(result.calls).toHaveLength(4);
  });

  it("refuses to call Azure without the login wrapper's subscription alias", () => {
    const result = bootstrap({ SUBSCRIPTION_NAME: "" });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("withAcrClient must establish the subscription login");
    expect(result.calls).toEqual([]);
  });
});

function bootstrap(overrides: Record<string, string> = {}) {
  const directory = mkdtempSync(path.join(tmpdir(), "web-acr-bootstrap-"));
  const calls = path.join(directory, "calls");
  try {
    writeFileSync(path.join(directory, "az"), AZ_STUB, { mode: 0o700 });
    writeFileSync(calls, "");
    const result = spawnSync("/bin/sh", [SCRIPT], {
      encoding: "utf8",
      timeout: 5000,
      env: {
        PATH: directory,
        SUBSCRIPTION_NAME: "nonprod",
        DEPLOYMENT_ENVIRONMENT: "aat",
        REGISTRY_NAME: "registry",
        REGISTRY_SUBSCRIPTION: "registry-sub",
        REGISTRY_RESOURCE_GROUP: "registry-rg",
        BOOTSTRAP_CALLS: calls,
        BOOTSTRAP_LIST_RESULT: "true",
        BOOTSTRAP_LIST_ERROR: "",
        BOOTSTRAP_IMPORT_STATUS: "0",
        ...overrides
      }
    });
    if (result.error) throw result.error;
    return { status: result.status, stderr: result.stderr, calls: readFileSync(calls, "utf8").split("\n").filter(Boolean) };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
