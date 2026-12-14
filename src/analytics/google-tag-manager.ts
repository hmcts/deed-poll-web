/**
 * Whether a Google Tag Manager container actually loads, and so whether the CSP should allow Google's origins.
 *
 * The same test the GTM snippets make (`head-analytics.njk`, `body-start-analytics.njk`): any non-empty id counts, so the
 * CSP never blocks a loader the page has injected. `production.json` sets
 * `enabled` but the chart sets no container id, so keying the CSP on `enabled` alone allowed scripts from
 * `*.googletagmanager.com` on a service that never loads one (plan 20261213, decision 5).
 */
export function isGoogleTagManagerOn(gtm: GoogleTagManagerSettings): boolean {
  return gtm.enabled === true && typeof gtm.containerId === "string" && gtm.containerId !== "";
}

export interface GoogleTagManagerSettings {
  enabled?: boolean;
  containerId?: string;
}
