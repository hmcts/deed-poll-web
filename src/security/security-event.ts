/**
 * The one place a security or business event is logged (plan `docs/plans/20261213-owasp-telemetry-events-resilience.md`,
 * decision 2).
 *
 * A structured `console.info` line rather than `trackEvent`: App Insights' console collection already ships it and
 * correlates it with its request through the operation id, and the monitoring client is not reachable from `src/`
 * without a new global.
 *
 * **Nothing here identifies anyone.** The line holds a fixed name, a reason from that name's fixed set and the route
 * pattern, never the raw URL, whose path can carry a draft id. A middleware runs before any route matches, so its
 * events carry `UNROUTED`.
 */

const UNROUTED = "unrouted";

export function recordSecurityEvent(event: SecurityEvent, route: string | undefined, logger: Pick<Console, "info"> = console): void {
  logger.info(JSON.stringify({ securityEvent: event.name, reason: event.reason, route: route ?? UNROUTED }));
}

export type SecurityEvent =
  | { name: "sign-in"; reason: "citizen" | "no-citizen-role" }
  | { name: "sign-in-refused"; reason: "cancelled" | "idam-error" | "code-exchange-failed" | "state-mismatch" | "no-flow" | "cookies-not-kept" }
  | { name: "sign-out"; reason: "requested" }
  | { name: "session-timeout"; reason: SessionTimeoutReason }
  | { name: "csrf-refused"; reason: "missing-token" | "wrong-token" }
  | { name: "rate-limited"; reason: "posts" | "page-views" }
  | { name: "payment-started"; reason: "handed-over" | "already-paid" }
  | { name: "submitted"; reason: "api-accepted" }
  | { name: "submission-refused"; reason: "unstored-evidence" | "payment-required" | "api-refused" | "api-unavailable" | "signed-out" };

export type SessionTimeoutReason = "idle-limit" | "absolute-limit" | "slow-payer-return" | "token-refused";
