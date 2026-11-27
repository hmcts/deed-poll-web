/**
 * The URL the card page sends the applicant back to.
 *
 * It has to be absolute — the applicant is on a third-party payment page when it is used — and it
 * deliberately carries **nothing**: no payment reference, no amount, no status. A return URL is the one
 * part of a payment flow the applicant can edit, so anything in it that decided what the service
 * displayed as paid would be tamperable. `/payment-return` asks the API instead.
 *
 * `WEB_PUBLIC_URL` wins when it is set. Derived from the request otherwise, which behind the platform's
 * ingress means the `X-Forwarded-*` headers (`trust proxy` is on) — convenient for local runs and for
 * review environments whose hostname is not known at deploy time, but a caller-supplied `Host` decides
 * where this applicant comes back to. There is nothing in the URL to steal, and the payment is bound to
 * the application at the API rather than to whoever returns; setting `WEB_PUBLIC_URL` in a deployed
 * environment closes it anyway and is the reason the override exists.
 */
import type { Request } from "express";
import { PAYMENT_RETURN_PATH } from "./payment-paths.js";

export function paymentReturnUrl(req: Request): string {
  return `${publicOrigin(req)}${PAYMENT_RETURN_PATH}`;
}

function publicOrigin(req: Request): string {
  const configured = process.env.WEB_PUBLIC_URL?.trim();
  if (configured) return withoutTrailingSlashes(configured);

  return `${req.protocol}://${req.get("host") ?? "localhost"}`;
}

function withoutTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === "/") end--;
  return value.slice(0, end);
}
