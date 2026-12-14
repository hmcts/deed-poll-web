/**
 * Driving the mock `deed-poll-api` from a spec.
 *
 * The real API does not exist yet (`docs/external-dependencies.md`), so the journey ends at the mock in
 * every environment this suite runs in. What a payment does is decided by the mock's SCENARIO, switched
 * over HTTP rather than by restarting the process with a different environment variable — which is what
 * lets one Playwright run walk a successful payment and then a failed one.
 *
 * The scenario is process-global state in the mock, so two specs that set different scenarios must not
 * run at the same time. That is why the journey specs share one file and run in serial mode.
 */
const MOCK_API_URL = process.env.DEED_POLL_API_MOCK_URL || "http://localhost:3200";

/**
 * Put the mock into `scenario` for the requests that follow.
 *
 * The name is not checked here. The mock answers 400 to one it does not recognise, and this throws on
 * that, so a scenario renamed in `libs/deed-poll-api-client/src/mock/fixtures.ts` fails the spec loudly
 * instead of silently leaving the previous behaviour in place — which would show up as a payment test
 * that passes while testing the wrong path.
 */
export async function useMockScenario(scenario: MockScenario): Promise<void> {
  const response = await fetch(`${MOCK_API_URL}/__mock/scenario`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ scenario })
  });

  if (!response.ok) {
    throw new Error(`Could not switch the mock deed-poll-api at ${MOCK_API_URL} to "${scenario}": ${response.status} ${await response.text()}`);
  }
}

/** The scenarios `MOCK_SCENARIOS` offers. Only the ones these specs use are named. */
export type MockScenario = "happy-path" | "payment-failure" | "payment-pending" | "payments-unavailable";

/**
 * Forget every application the mock holds, which is what an expired or deleted draft looks like to a citizen whose
 * session still names it. The scenario is left as it was.
 */
export async function forgetMockApplications(): Promise<void> {
  const response = await fetch(`${MOCK_API_URL}/__mock/reset`, { method: "POST" });
  if (!response.ok) throw new Error(`Could not reset the mock deed-poll-api at ${MOCK_API_URL}: ${response.status}`);
}

/**
 * Stage applications for the next citizen the mock lists for, as if that citizen had made them: names from
 * `MOCK_SEED_APPLICATIONS` in `libs/deed-poll-api-client/src/mock/fixtures.ts`, listed newest last. The mock
 * answers 400 to a name it does not have, and this throws on that.
 */
export async function seedMockApplications(applications: MockSeedName[]): Promise<void> {
  const response = await fetch(`${MOCK_API_URL}/__mock/seed`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ applications })
  });
  if (!response.ok) throw new Error(`Could not seed the mock deed-poll-api at ${MOCK_API_URL}: ${response.status} ${await response.text()}`);
}

/** The seed fixtures these specs use. */
export type MockSeedName = "draft" | "untitled-draft" | "paid-draft" | "received" | "being-considered";

/**
 * Make the mock refuse the next upload with the api's `code`, once, as deed-poll-api would. The page's copy for it is
 * the thing under test, and the mock's own checks cannot produce most codes: it cannot tell a password-protected PDF
 * from any other. The mock answers 400 to a code it does not know, and this throws on that.
 */
export async function refuseNextUpload(code: MockUploadRefusal): Promise<void> {
  const response = await fetch(`${MOCK_API_URL}/__mock/refuse-upload`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code })
  });
  if (!response.ok) throw new Error(`Could not make the mock deed-poll-api at ${MOCK_API_URL} refuse an upload: ${response.status} ${await response.text()}`);
}

/** The refusal codes `MOCK_UPLOAD_REFUSALS` offers. Only the ones these specs use are named. */
export type MockUploadRefusal = "DOCUMENT_CONTENT";
