/**
 * Where the citizen's dashboard, "Your applications", lives (plan `docs/plans/20261214-citizen-3b-dashboard.md`).
 */

export const APPLICATIONS_PATH = "/applications";

/** The api's draft ids are UUIDs. */
const APPLICATION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The hidden field the dashboard's "Start a new application" posts to `/start-again`, which otherwise deletes the open
 * draft. From the dashboard the open draft is one of the applications listed there, so starting another must not delete
 * it (plan decision 1). A crafted post can only spare the poster's own draft.
 */
export const KEEP_OPEN_DRAFT = { name: "_keepDraft", value: "keep" } as const;

/**
 * Where a delete lands, saying how it went. A query the dashboard reads rather than a flash on the session: it needs no
 * session write, and a forged one only shows its own visitor a banner (plan decision 3).
 */
export const DELETED_PATH = `${APPLICATIONS_PATH}?deleted=1`;

/** Where a refused delete lands: the draft holds a payment, so the api kept it (plan decision 3). */
export const HOLDS_PAYMENT_PATH = `${APPLICATIONS_PATH}?notDeleted=holds-payment`;

/**
 * Where a new application the api refused lands: the citizen already has as many drafts open as the api allows, so
 * nothing was created (plan `docs/plans/20261214-citizen-5b-web-evidence-uploads.md`, decision 6).
 */
export const TOO_MANY_DRAFTS_PATH = `${APPLICATIONS_PATH}?notStarted=too-many-drafts`;

/**
 * Whether a path's id could be a draft's. Checked before the api is asked, because `logApiFailure` redacts only
 * UUID-shaped segments: anything else typed into a hand-edited URL would be written to the log as it is.
 */
export function isApplicationId(id: string): boolean {
  return APPLICATION_ID.test(id);
}

export function continuePath(id: string): string {
  return `${APPLICATIONS_PATH}/${encodeURIComponent(id)}/continue`;
}

export function deletePath(id: string): string {
  return `${APPLICATIONS_PATH}/${encodeURIComponent(id)}/delete`;
}
