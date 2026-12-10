/**
 * `/payment-unavailable` — the api cannot take a payment, or submit one, at the moment.
 *
 * Reached from check your answers, `/pay` and the return route when the api answers 503 or cannot be reached
 * (`docs/plans/completed/20261210-govuk-pay-cutover.md`, decisions 4, 7 and 9). The answers are in the citizen's draft at the
 * api, so the page says they are saved and to try later. It asks the api nothing: it is where a citizen is sent
 * when the api cannot answer, and it states nothing about the payment.
 */
import type { RequestHandler } from "express";
import { assertMirroredCopy, localeCopy } from "../../journey/page-copy.js";

const ID = "payment-unavailable";

const en = {
  title: "Sorry, you cannot pay at the moment",
  body: "Your answers are saved. Try again later."
};

const cy: typeof en = {
  title: "Mae'n ddrwg gennym, ni allwch dalu ar hyn o bryd",
  body: "Mae eich atebion wedi'u cadw. Rhowch gynnig arall arni yn nes ymlaen."
};

const COPY = { en, cy };

assertMirroredCopy(ID, COPY);

export const GET: RequestHandler = (_req, res) => {
  const copy = localeCopy(COPY, res);

  res.render(ID, { title: copy.title, body: copy.body });
};
