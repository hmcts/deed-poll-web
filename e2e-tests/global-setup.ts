/**
 * Seed the citizen `sign-in.ts` signs in as, in the local IDAM simulator. Skipped against a deployed environment
 * (`TEST_URL`), where the smoke tests sign nobody in.
 *
 * The simulator keeps accounts in memory, so a restarted container needs seeding again; an account that already
 * exists is fine.
 */
import { CITIZEN } from "./tests/deed-poll/sign-in.js";

const SIMULATOR = process.env.IDAM_SIMULATOR_URL ?? "http://127.0.0.1:5556";

export default async function globalSetup(): Promise<void> {
  if (process.env.TEST_URL) return;

  const response = await fetch(`${SIMULATOR}/testing-support/accounts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: CITIZEN.email, forename: "A", surname: "Citizen", password: CITIZEN.password, roles: [{ code: "citizen" }] })
  }).catch((error: unknown) => {
    throw new Error(`The IDAM simulator is not reachable at ${SIMULATOR}. Start deed-poll-admin's \`deed-poll-idam\` container first. (${String(error)})`);
  });
  if (!response.ok && response.status !== 409) throw new Error(`Could not seed the e2e citizen: ${response.status}`);
}
