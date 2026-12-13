/**
 * The signed-in citizen, and the sign-in flow in progress, as held in the session.
 *
 * Under one key, as the journey keeps `deedPollJourney`, so nothing else in the session can be mistaken for a
 * sign-in. Tokens stay server-side here and never reach a cookie (plan decision 5).
 */
import { clearJourney } from "@hmcts/deed-poll-journey";
import type { Request } from "express";
import type { Session } from "express-session";
import { clearEligibility, eligibilityNationality, recordEligibility } from "../eligibility/eligibility.js";
import type { AuthFlowState, SignedInCitizen } from "./idam.js";

const SESSION_KEY = "citizenSignIn";

export function startFlow(session: Session, flow: AuthFlowState): void {
  const store = session as CitizenSession;
  store[SESSION_KEY] = { ...store[SESSION_KEY], flow };
}

/** The flow in progress, left in place: the callback reads it, and consumes it only once IDAM's `state` matches. */
export function peekFlow(session: Session): AuthFlowState | undefined {
  return (session as CitizenSession)[SESSION_KEY]?.flow;
}

/** The flow in progress, removed as it is read, so a callback URL can be redeemed once. */
export function takeFlow(session: Session): AuthFlowState | undefined {
  const store = session as CitizenSession;
  const flow = store[SESSION_KEY]?.flow;
  if (flow) store[SESSION_KEY] = { ...store[SESSION_KEY], flow: undefined };
  return flow;
}

export function signedInCitizen(session: Session | undefined): SessionCitizen | undefined {
  return (session as CitizenSession | undefined)?.[SESSION_KEY]?.citizen;
}

/**
 * Sign the citizen in on a new, empty session.
 *
 * **Nothing from before sign-in is carried across** (plan decision 5, Birch's review), except the eligibility
 * check's one answer, re-checked against the options on the way (decision 3). Web's existing
 * `regenerateSession` carries everything, which is right after submission and wrong here: a session that existed
 * before sign-in may have been planted, and whatever it held would become the citizen's. A new id also means a
 * session id seen before sign-in is worth nothing after it.
 *
 * Saved before resolving, so the session is in the store before the redirect that follows reaches another pod.
 */
export function signIn(req: Request, citizen: SignedInCitizen): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  const record: SessionCitizen = {
    uid: citizen.uid,
    accessToken: citizen.accessToken,
    idToken: citizen.idToken,
    expiresAt: citizen.expiresAt,
    authenticatedAt: now,
    lastSeenAt: now
  };

  const nationality = eligibilityNationality(req.session);

  return new Promise((resolve, reject) => {
    req.session.regenerate((error) => {
      if (error) return reject(error);
      (req.session as CitizenSession)[SESSION_KEY] = { citizen: record };
      if (nationality) recordEligibility(req.session, nationality);
      req.session.save((saveError) => (saveError ? reject(saveError) : resolve()));
    });
  });
}

/**
 * Give a signed-in citizen who is starting again a new session that holds only their sign-in.
 *
 * Clearing the journey on the same session was not enough: the store lets the last write win, so a slower request that
 * had read the session before start-again could write the abandoned draft id and its payment hand-over marker back,
 * and with them the slow-payer exception that skips IDAM's end-session (plan
 * `docs/plans/20261213-start-again-stale-session.md`). Regenerating destroys the old record, and the guarded store
 * refuses to recreate a record that is gone. Nothing else is carried, not even the eligibility answer, as before.
 *
 * Never rejects: the citizen asked to start again and an error page is not starting again. express-session's
 * `regenerate` generates the new session even when destroying the old record fails, so on that error the old record is
 * still in the store with the abandoned draft: it is cleared to the sign-in and saved under its own id, which is what
 * the clear used to do, before the new session is saved.
 */
export function startAfresh(req: Request, logger: Pick<Console, "error"> = console): Promise<void> {
  const citizen = signedInCitizen(req.session);
  const previous = req.session;

  return new Promise((resolve) => {
    req.session.regenerate(async (error) => {
      if (error) {
        logger.error("Could not regenerate the session on starting again");
        leaveOnlySignIn(previous, citizen);
        await saveSession(previous, logger);
      }
      leaveOnlySignIn(req.session, citizen);
      await saveSession(req.session, logger);
      resolve();
    });
  });
}

/** Record activity. Only the timestamp changes, so the idle limit runs from the last page the citizen asked for. */
export function touchLastSeen(session: Session, now: number): void {
  const store = session as CitizenSession;
  const citizen = store[SESSION_KEY]?.citizen;
  if (citizen) store[SESSION_KEY] = { ...store[SESSION_KEY], citizen: { ...citizen, lastSeenAt: now } };
}

/**
 * End the session here, answering the ID token IDAM's end-session needs. Destroyed rather than emptied, so the guarded
 * store refuses any request still in flight that would write it back (E01).
 */
export function endSession(req: Request): Promise<string | undefined> {
  const idToken = signedInCitizen(req.session)?.idToken;

  return new Promise((resolve, reject) => {
    req.session.destroy((error) => (error ? reject(error) : resolve(idToken)));
  });
}

function leaveOnlySignIn(session: Session, citizen: SessionCitizen | undefined): void {
  clearJourney(session);
  clearEligibility(session);
  if (citizen) (session as CitizenSession)[SESSION_KEY] = { citizen };
  else delete (session as CitizenSession)[SESSION_KEY];
}

function saveSession(session: Session, logger: Pick<Console, "error">): Promise<void> {
  return new Promise((resolve) => {
    session.save((error) => {
      if (error) logger.error("Could not save the session on starting again");
      resolve();
    });
  });
}

/** What is kept of a signed-in citizen. Roles are not: nothing here decides anything from them (decision 2). */
export interface SessionCitizen {
  /** IDAM's user id, which phase 2's api owns applications by. Never logged. */
  uid: string;
  accessToken: string;
  idToken?: string;
  /** Unix seconds. The session ends when the access token does. */
  expiresAt: number;
  authenticatedAt: number;
  lastSeenAt: number;
}

interface CitizenSession extends Session {
  [SESSION_KEY]?: { flow?: AuthFlowState; citizen?: SessionCitizen };
}
