export const REDACTED = "REDACTED";

/**
 * A URL with its query replaced by a marker, for telemetry.
 *
 * The OAuth callback's query carries the authorisation code and state, which have no business persisting in App
 * Insights (OWASP assessment D3). The marker tells on-call that a query existed without saying what it was.
 *
 * Not an allowlist of "safe" parameters: no parameter here is worth a parser that could keep the wrong one.
 */
export function redactUrl(url: string): string {
  const cut = url.search(/[?#]/);
  if (cut === -1) {
    return url;
  }

  const base = url.slice(0, cut);
  const hasQuery = url[cut] === "?" && url.slice(cut + 1).split("#")[0] !== "";
  return hasQuery ? `${base}?${REDACTED}` : base;
}
