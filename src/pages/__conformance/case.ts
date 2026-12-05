/**
 * `GET /__conformance/case` — read-only case state, for the conformance harness only.
 *
 * NAT-5 and MIN-6 are about **server state**, not about anything a page renders: that the section's
 * provenance is recorded from the agreed vocabulary, and that the minor journey records its subject.
 * Neither is observable from the HTML, so the harness asks for state at this path
 * (`test/conformance/improvements/redesign.test.js`) and reports "no case-state endpoint found" without
 * it — which is why the criteria were unmeasured rather than failing.
 *
 * **Reads the draft.** The citizenship record is held by `deed-poll-api` with the answers, so this opens the draft first;
 * it still returns the record and the subject, never `answers`.
 *
 * **Not present in production.** The guard is `NODE_ENV === "production"` → 404, and it fails closed:
 * the endpoint exists only where the variable says it is safe, rather than being disabled by a flag
 * someone has to remember to set. A citizen-facing service must not publish session contents.
 *
 * **Deliberately narrow.** It returns the citizenship record and the nationality subject, not the answer
 * set. Every other answer is applicant PII — names, dates of birth, addresses — and a debug endpoint that
 * happens to dump them is exactly how PII leaves a service by accident. If a future criterion needs
 * another field, add that field, not `state.answers`.
 *
 * **Read-only, in the strict sense.** It never writes to the session. Where no record exists yet it says
 * so with `recorded: false` and reports what the current answers would derive, because the harness reads
 * a fresh session and "no section determined yet" is a real state that the vocabulary has a word for. It
 * does not create the record — that happens when `/citizenshipsection` is shown, which is the moment a
 * derived answer becomes part of the application (NAT-2), and moving it here would let an application
 * acquire a section nobody was shown.
 */
import { deriveCitizenshipSection, getJourney } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { openDraft } from "../../journey/draft-session.js";

export const GET = async (req: Request, res: Response) => {
  if (process.env.NODE_ENV === "production") {
    res.status(404).end();
    return;
  }

  // The record is in the citizen's draft, not the session (plan `20261202-citizen-2c-save-and-return.md`, decision 11).
  // A draft that cannot be read reads as no record yet, which is what the harness does with a fresh session.
  await openDraft(req);
  const state = getJourney(req.session);
  const recorded = state.citizenship;
  const citizenship = recorded ?? deriveCitizenshipSection(state.answers);

  res.set("Cache-Control", "no-store").json({
    recorded: Boolean(recorded),
    nationalitySection: citizenship.section,
    nationalitySectionProvenance: citizenship.provenance,
    // Written by the minor journey, which is plan 02 — null until then. Exposed now so MIN-6 fails on
    // the value being absent rather than on the endpoint being absent, which are different problems.
    nationalitySubject: state.answers.nationalitySubject ?? null
  });
};
