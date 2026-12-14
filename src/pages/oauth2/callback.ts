/**
 * Where IDAM sends the browser back with an authorization code.
 *
 * The `state` and PKCE checks happen inside `completeLogin`, against values from this session, so a code obtained
 * in another browser cannot be redeemed here. Ported from deed-poll-admin's `src/pages/oauth2/callback.ts`, without
 * its staff access check: a citizen needs no role (plan decision 2).
 */
import { listApplications } from "@hmcts/deed-poll-api-client";
import { getJourney, JOURNEY_START_PATH, setApplicationId } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { apiConfig } from "../../api/deed-poll-api.js";
import { peekFlow, signIn, takeFlow } from "../../auth/citizen-session.js";
import { callbackUrl, completeLogin, describeIdamError, RESTART_STATE_SUFFIX } from "../../auth/idam.js";
import { readIdamSettings } from "../../auth/idam-settings.js";
import { safeReturnTo } from "../../auth/return-to.js";
import { APPLICATIONS_PATH } from "../../dashboard/dashboard-paths.js";
import { saveSession } from "../../dashboard/save-session.js";
import { openDraftUploads } from "../../journey/draft-session.js";
import { assertMirroredCopy, localeCopy } from "../../journey/page-copy.js";
import { PAYMENT_RETURN_PATH } from "../../payment/payment-paths.js";
import { recordSecurityEvent } from "../../security/security-event.js";

const CITIZEN_ROLE = "citizen";

const en = {
  title: "There is a problem signing you in",
  cancelled: "Signing in was cancelled.",
  failed: "We could not sign you in. This can happen if you used the back button or signed in from an old link.",
  action: "Try signing in again",
  cookies: "We could not keep you signed in. Check that your browser allows cookies from this service, then try again."
};
const cy = { ...en };
assertMirroredCopy("sign-in-failed", { en, cy });

export const GET = async (req: Request, res: Response) => {
  const flow = peekFlow(req.session);

  // A bookmarked callback, a replayed code, a session that expired while the citizen was at IDAM, or an activation
  // link opened in another browser. All are put right by signing in again, so the first is restarted. A second, from
  // a sign-in that was itself that restart, means the session cookie is not being kept, and restarting again would
  // loop until the browser gave up (Birch's review, finding 5).
  if (!flow) {
    if (typeof req.query.state === "string" && req.query.state.endsWith(RESTART_STATE_SUFFIX)) {
      recordSecurityEvent({ name: "sign-in-refused", reason: "cookies-not-kept" }, req.route?.path);
      const copy = localeCopy({ en, cy }, res);
      return res.status(400).render("sign-in-failed", { ...copy, reason: copy.cookies, loginPath: "/login" });
    }
    recordSecurityEvent({ name: "sign-in-refused", reason: "no-flow" }, req.route?.path);
    return res.redirect("/login?retry=1");
  }

  // Checked for an error response too, since IDAM echoes `state` on both, and before the flow is consumed: a link to
  // `/oauth2/callback?error=x` made by someone else must not be able to spend a sign-in in progress (Birch, P1-4).
  // A mismatch is also a second tab or the back button, so it starts again, to where the citizen was going.
  if (req.query.state !== flow.state) {
    recordSecurityEvent({ name: "sign-in-refused", reason: "state-mismatch" }, req.route?.path);
    return res.redirect(`/login?returnTo=${encodeURIComponent(flow.returnTo)}`);
  }
  takeFlow(req.session);

  const copy = localeCopy({ en, cy }, res);

  // IDAM reports a refusal by redirecting here with `?error=`. Only a fixed sentence is shown and logged:
  // the query's own text is whatever the link that started the flow put there.
  if (typeof req.query.error === "string") {
    console.warn("IDAM sign-in returned an error");
    const isCancelled = req.query.error === "access_denied";
    recordSecurityEvent({ name: "sign-in-refused", reason: isCancelled ? "cancelled" : "idam-error" }, req.route?.path);
    const reason = isCancelled ? copy.cancelled : copy.failed;
    return res.status(403).render("sign-in-failed", { ...copy, reason, loginPath: loginPath(flow.returnTo) });
  }

  const settings = readIdamSettings();
  let citizen: Awaited<ReturnType<typeof completeLogin>>;
  try {
    citizen = await completeLogin(settings, flow, callbackUrl(settings, req.originalUrl));
  } catch (error) {
    // Logged, because only the log tells a forged state from an outage or a wrong client secret.
    console.error("IDAM authorization code exchange failed:", describeIdamError(error));
    recordSecurityEvent({ name: "sign-in-refused", reason: "code-exchange-failed" }, req.route?.path);
    return res.status(403).render("sign-in-failed", { ...copy, reason: copy.failed, loginPath: loginPath(flow.returnTo) });
  }

  // Logged, not refused (decision 2): the api's ownership check is what protects an application. Fixed text, so
  // nothing identifies the user.
  const hasCitizenRole = citizen.roles.includes(CITIZEN_ROLE);
  if (!hasCitizenRole) console.warn("A user without the citizen role signed in");

  await signIn(req, citizen);
  recordSecurityEvent({ name: "sign-in", reason: hasCitizenRole ? "citizen" : "no-citizen-role" }, req.route?.path);

  // Checked again although `/login` checked it before storing it: this sink should not depend on every writer of
  // the flow remembering to.
  const returnTo = safeReturnTo(flow.returnTo);

  res.redirect(await landingPath(req, returnTo, citizen.accessToken));
};

function loginPath(returnTo: string): string {
  return `/login?returnTo=${encodeURIComponent(safeReturnTo(returnTo))}`;
}

/**
 * A citizen who was only starting lands on "Your applications" when they have any, drafts or submitted, and otherwise on
 * the start of a new application (plan `docs/plans/20261214-citizen-3b-dashboard.md`, decision 4). A specific page
 * wins, but the newest draft is still opened, so a journey page reached after a session ended reads it rather than
 * starting a second draft. **Except a payment return**, which names the draft that was paid for: opening another would
 * put a different id on the session and leave the paid one unsubmitted. A sign-in never fails because the api cannot
 * answer.
 */
async function landingPath(req: Request, returnTo: string, accessToken: string): Promise<string> {
  if (returnTo === PAYMENT_RETURN_PATH || returnTo.startsWith(`${PAYMENT_RETURN_PATH}/`)) return returnTo;

  const isStarting = returnTo === "/" || returnTo === JOURNEY_START_PATH;
  const listed = await listApplications(accessToken, apiConfig(), isStarting ? { include: "submitted" } : {});
  if (!listed.ok) {
    console.error(`Could not list the citizen's applications at sign-in: ${listed.error.kind}`);
    return isStarting ? JOURNEY_START_PATH : returnTo;
  }
  if (isStarting) return listed.data.length > 0 ? APPLICATIONS_PATH : JOURNEY_START_PATH;

  // Without `include` the api lists drafts only, newest first.
  const newest = listed.data[0];
  if (!newest) return returnTo;
  setApplicationId(getJourney(req.session), newest.id);
  // Its files, so its upload pages list what the api holds (plan 5b decision 3). A failed read leaves them unknown
  // rather than failing the sign-in: the upload pages and check your answers read them again before drawing a list or
  // deciding the gate, and the submit path refuses a session with no record of them.
  const uploads = await openDraftUploads(req);
  if (!uploads.ok) console.error(`Could not list the newest draft's documents at sign-in: ${uploads.failure}`);
  if (!(await saveSession(req))) {
    // The draft is not open if the session could not say so.
    setApplicationId(getJourney(req.session), undefined);
    console.error("Could not save the session while opening the newest draft at sign-in");
  }
  return returnTo;
}
