/**
 * Run the mock API as a process: `yarn mock:api`, and part of `yarn dev`.
 *
 *   yarn mock:api --port 3200
 *   DEED_POLL_API_MOCK_SCENARIO=payment-failure yarn mock:api
 *   DEED_POLL_API_MOCK_RETURN_URL=http://localhost:3000/payment-return yarn mock:api
 *
 * 3200 by default, clear of the web app (3000), the API (3001) and the conformance fixtures (3100).
 */
import { DEFAULT_SCENARIO, isMockScenario } from "./fixtures.js";
import { startMockApi } from "./server.js";

const DEFAULT_PORT = 3200;

const flag = process.argv.indexOf("--port");
const port = Number(flag === -1 ? (process.env.DEED_POLL_API_MOCK_PORT ?? DEFAULT_PORT) : process.argv[flag + 1]);
const requested = process.env.DEED_POLL_API_MOCK_SCENARIO;

if (requested !== undefined && !isMockScenario(requested)) {
  // Failing loudly beats starting in the default scenario: a typo would otherwise look like a bug in
  // the app under test rather than in the command that started the mock.
  console.error(`Unknown DEED_POLL_API_MOCK_SCENARIO: ${requested}`);
  process.exit(1);
}

const mock = await startMockApi({
  port,
  scenario: isMockScenario(requested) ? requested : DEFAULT_SCENARIO,
  // The api's own return URL, which its stand-in card page sends the browser back to with `/{draftId}`.
  returnUrl: process.env.DEED_POLL_API_MOCK_RETURN_URL
});

console.log(`mock deed-poll-api listening on ${mock.url} (scenario: ${mock.scenario})`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    void mock.close().then(() => process.exit(0));
  });
}
