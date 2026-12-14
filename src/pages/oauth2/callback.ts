/**
 * Where IDAM sends the browser back with an authorization code.
 *
 * The `state` and PKCE checks happen inside `completeLogin`, against values from this session, so a code obtained
 * in another browser cannot be redeemed here. Ported from deed-poll-admin's `src/pages/oauth2/callback.ts`, without
 * its staff access check: a citizen needs no role (plan decision 2).
 */
import { JOURNEY_START_PATH } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { peekFlow, signIn, takeFlow } from "../../auth/citizen-session.js";
import { callbackUrl, completeLogin, describeIdamError, RESTART_STATE_SUFFIX } from "../../auth/idam.js";
import { readIdamSettings } from "../../auth/idam-settings.js";
import { safeReturnTo } from "../../auth/return-to.js";
import { assertMirroredCopy, localeCopy } from "../../journey/page-copy.js";
import { resumeSavedApplication } from "../../journey/resume.js";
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

  // The saved application is opened whatever the citizen was heading for, so a page they reach later reads it rather
  // than starting a second draft. Only a citizen who was just starting is moved to it; a specific page wins.
  // **Except a payment return**, which names the draft that was paid for: opening the newest draft instead would put
  // a different id on the session, and the return route would follow the session's id and leave the paid one
  // unsubmitted. The return route reads the path's draft itself, under the api's owner-scoped answer.
  const isPaymentReturn = returnTo === PAYMENT_RETURN_PATH || returnTo.startsWith(`${PAYMENT_RETURN_PATH}/`);
  const resumed = isPaymentReturn ? undefined : await resumeSavedApplication(req, citizen.accessToken);
  const wasStarting = returnTo === "/" || returnTo === JOURNEY_START_PATH;
  res.redirect(wasStarting && resumed ? resumed : returnTo);
};

function loginPath(returnTo: string): string {
  return `/login?returnTo=${encodeURIComponent(safeReturnTo(returnTo))}`;
}
