/**
 * `/application-not-sent` — the return route refused to submit, because the journey holds uploaded evidence the api
 * has not stored, or the session has no record of its files at all (`docs/plans/completed/20261213-upload-evidence-gate.md`,
 * decision 3).
 *
 * Check your answers stops this before payment, so only a payment started before the gate, a return after signing
 * in again, or a crafted return lands here: the citizen may have paid. They are told nothing was sent, not to pay again, and how to reach the
 * service. The contact details are `serviceConfig`'s, as the contact page shows them.
 */
import type { RequestHandler } from "express";
import { assertMirroredCopy, localeCopy } from "../../journey/page-copy.js";

const ID = "application-not-sent";

const en = {
  title: "Your application has not been sent",
  body: "This service cannot receive documents online yet, so we have not sent your application.",
  doNotPayAgain: "If you have paid, do not pay again. Contact us and give the date you paid.",
  sendMessage: "Send us a message",
  telephone: "Telephone"
};

// TODO(welsh): `title`, `body` and `doNotPayAgain` are English placeholders until translated.
const cy: typeof en = {
  title: "Your application has not been sent",
  body: "This service cannot receive documents online yet, so we have not sent your application.",
  doNotPayAgain: "If you have paid, do not pay again. Contact us and give the date you paid.",
  sendMessage: "Anfonwch neges atom",
  telephone: "Ffôn"
};

const COPY = { en, cy };

assertMirroredCopy(ID, COPY);

export const GET: RequestHandler = (_req, res) => {
  const copy = localeCopy(COPY, res);

  res.render(ID, { title: copy.title, body: copy.body, doNotPayAgain: copy.doNotPayAgain, sendMessage: copy.sendMessage, telephone: copy.telephone });
};
