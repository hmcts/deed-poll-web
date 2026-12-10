/**
 * `/payment-problem` — a paid draft the api will not submit.
 *
 * Reached from the return route when the submit answers 409 `PAYMENT_ALREADY_USED`, 400, 404, or `STALE_REVISION`
 * twice (`docs/plans/completed/20261210-govuk-pay-cutover.md`, decisions 7 and 9). None of those should be reachable through
 * the pages, and none is something the citizen can fix: the money may have been taken, so the page tells them not to
 * pay again and to contact the service with the date they paid. The contact details are the service's own
 * (`serviceConfig` in `src/locales`), as the contact page shows them.
 *
 * It asks the api nothing and states nothing about the payment beyond what brought the citizen here.
 */
import type { RequestHandler } from "express";
import { assertMirroredCopy, localeCopy } from "../../journey/page-copy.js";

const ID = "payment-problem";

const en = {
  title: "Sorry, there is a problem with your application",
  body: "Do not pay again. Contact us and give the date you paid.",
  sendMessage: "Send us a message",
  telephone: "Telephone"
};

const cy: typeof en = {
  title: "Mae'n ddrwg gennym, mae problem gyda'ch cais",
  body: "Peidiwch â thalu eto. Cysylltwch â ni a rhowch y dyddiad y gwnaethoch dalu.",
  sendMessage: "Anfonwch neges atom",
  telephone: "Ffôn"
};

const COPY = { en, cy };

assertMirroredCopy(ID, COPY);

export const GET: RequestHandler = (_req, res) => {
  const copy = localeCopy(COPY, res);

  res.render(ID, { title: copy.title, body: copy.body, sendMessage: copy.sendMessage, telephone: copy.telephone });
};
