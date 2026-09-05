/**
 * Give the applicant a new session id at the moment their application becomes valuable.
 *
 * Session fixation: anyone who can plant a known session id in a browser — a shared machine, a library
 * terminal, a phishing link that sets the cookie — holds that id afterwards. Before submission the id is
 * worth a part-finished form; after it, the session carries the application id and the reference number
 * that identifies a filed deed poll. Rotating the id at that point means an id captured beforehand is
 * already dead by the time it is worth anything.
 *
 * Everything the session held is carried across. The point is to change the identifier, not to log the
 * applicant out of their own journey: they still have to be shown the fee, pay it, and be given their
 * reference.
 */
import type { Request } from "express";
import type { Session, SessionData } from "express-session";

/**
 * Session state that belongs to the session record rather than to the applicant.
 *
 * `cookie` is the only own enumerable property express-session puts there itself — `id` and `req` are
 * defined non-enumerable, and `save`/`touch`/`regenerate` live on the prototype — and the new session
 * arrives with its own, freshly dated.
 */
const NOT_CARRIED = new Set(["cookie"]);

/**
 * Regenerate the session, keeping its contents.
 *
 * Never rejects. It is called immediately after an application has been accepted by `deed-poll-api`, and
 * failing the request at that point would show an error page to someone whose deed poll HAS been filed,
 * losing them the reference. A failed rotation leaves the old id in place, which is where it already was.
 *
 * The new session is SAVED before this resolves, rather than being left to be written when the response
 * ends: the caller's next act is a redirect, and the browser can be back with the new cookie before an
 * unawaited write has reached Redis — which would look to the next page like an applicant with no
 * application at all.
 */
export function regenerateSession(req: Request, logger: Pick<Console, "error"> = console): Promise<void> {
  const carried = contentsOf(req.session);

  return new Promise((resolve) => {
    req.session.regenerate((error) => {
      if (error) {
        logger.error("Could not regenerate the session after submission:", error);
        resolve();
        return;
      }

      Object.assign(req.session, carried);
      req.session.save((saveError) => {
        if (saveError) logger.error("Could not save the regenerated session:", saveError);
        resolve();
      });
    });
  });
}

function contentsOf(session: Session): Partial<SessionData> {
  const entries = Object.entries(session).filter(([key]) => !NOT_CARRIED.has(key));
  return Object.fromEntries(entries) as Partial<SessionData>;
}
