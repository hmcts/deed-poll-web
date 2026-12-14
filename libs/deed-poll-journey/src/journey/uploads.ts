/**
 * The upload rules, and where a page's held files are recorded.
 *
 * Every limit here is enforced on the SERVER. The captured service's rules
 * (`.business_context/MoJ_forms/journey-map.md` §6, "Standard multiupload validation") are expressed
 * partly as an `accept` attribute, which is a hint to a file picker and nothing more: a crafted
 * request never sees it. `test/conformance/integrity/submission.test.js` I-6 and I-7 upload a
 * disallowed type and an oversized file precisely because an `accept` attribute cannot be trusted.
 *
 * Files accumulate across requests — the add-another-file affordance is a server round-trip, so it
 * works without JavaScript — which is why "has this field been answered?" cannot be decided from one
 * POST. `validatePage` takes a held-file count for exactly that reason.
 */
import type { JourneyState } from "./answer-store.js";

/** 7,340,032 bytes = 7MB, the captured `max_size`. */
export const MAX_UPLOAD_BYTES = 7_340_032;

/** The captured `max_files`. The page states a REMAINING count, not this cap — see the spec note. */
export const MAX_UPLOAD_FILES = 10;

/**
 * The captured `accept` allowlist, plus `text/rtf` (below).
 *
 * Wider than the visible page copy admits: spreadsheets, ODF and plain text are all accepted while
 * the page advertises only PDF, JPG/PNG and Word. That gap is a copy defect rather than a rule to
 * narrow — narrowing it here would reject documents the live service accepts today.
 */
export const ALLOWED_UPLOAD_MIME_TYPES: readonly string[] = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.oasis.opendocument.text",
  "application/vnd.oasis.opendocument.spreadsheet",
  "application/rtf",
  // The same format under its other registered name. The spec lists it for the consent letter page
  // (`journey-map.md` §4.4); one shared list rather than a per-field one, since it adds no new format.
  "text/rtf",
  "application/csv",
  "text/csv",
  "text/plain"
];

/**
 * Why an offered file was refused, or null when it is acceptable.
 *
 * A reason code rather than a message: the page's `en`/`cy` copy renders it, so a refusal reads in
 * the applicant's language and names the file. Order matters — the count is checked first, because
 * an eleventh file is refused whatever it contains.
 *
 * **`mimeType` is the client's word for it**, not the file's: it comes from the multipart part's own
 * `Content-Type` header, so a crafted request declaring `application/pdf` for arbitrary bytes passes
 * this. That is not a hole while the bytes are discarded — nothing stores or serves them — but it is
 * one the moment they are forwarded, and the fix belongs there: whatever calls `uploadDocument` has to
 * check the CONTENT (magic bytes, and the filename extension), not just what was declared. Recorded in
 * `docs/plans/01-walking-skeleton.md` under the documents item so the forwarding task inherits it.
 */
export function checkUpload(file: OfferedFile, heldCount: number): UploadRejection | null {
  if (heldCount >= MAX_UPLOAD_FILES) return "too-many-files";
  if (file.size <= 0) return "empty";
  if (file.size > MAX_UPLOAD_BYTES) return "too-large";
  if (!ALLOWED_UPLOAD_MIME_TYPES.includes(file.mimeType)) return "disallowed-type";

  return null;
}

/** Files already held for a field, oldest first. */
export function heldUploads(state: JourneyState, field: string): readonly HeldFile[] {
  return state.uploads?.[field] ?? [];
}

/** How many files are held for each field, in the shape `validatePage` expects. */
export function heldUploadCounts(state: JourneyState): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const [field, files] of Object.entries(state.uploads ?? {})) {
    counts[field] = files.length;
  }
  return counts;
}

/** Record an accepted file. The caller must have run `checkUpload` first. */
export function addUpload(state: JourneyState, field: string, file: HeldFile): void {
  state.uploads ??= {};
  state.uploads[field] = [...(state.uploads[field] ?? []), file];
}

/**
 * Has this file reached the api as a stored document?
 *
 * Only a `documentId` the api returned counts. An empty one is not evidence of storage, and nothing
 * else may stand in for it: the gate in `submissionBlocker` has no switch, by design
 * (`docs/plans/completed/20261213-upload-evidence-gate.md` decision 2).
 */
export function isStored(file: HeldFile): boolean {
  return (file.documentId ?? "") !== "";
}

/**
 * Does the journey hold any file, on any page, that the api has not stored?
 *
 * Route-blind on purpose: it is the submit path's check, where the answers that decide the route are not loaded.
 */
export function hasUnstoredUpload(state: JourneyState): boolean {
  return Object.values(state.uploads ?? {}).some((files) => files.some((file) => !isStored(file)));
}

/**
 * Forget a held file by its id.
 *
 * The applicant must be able to withdraw a document they attached by mistake, and an upload cannot
 * be corrected by re-uploading — the list only grows. Silently ignores an unknown id: a duplicate
 * removal (a double-clicked link, a back button) is not an error worth an error page.
 */
export function removeUpload(state: JourneyState, field: string, id: string): void {
  if (!state.uploads?.[field]) return;
  state.uploads[field] = state.uploads[field].filter((file) => file.id !== id);
}

/** A file as it arrives on a request, before it is accepted. */
export interface OfferedFile {
  name: string;
  mimeType: string;
  size: number;
}

/**
 * A file the service holds for a field.
 *
 * Metadata only, and deliberately so: this app has no store (`docs/plans/01-walking-skeleton.md`
 * decision 1) and a session is not one — a 7MB buffer per file, ten files, in Redis, is not a session.
 *
 * **THE BYTES ARE CURRENTLY DISCARDED.** They are read for validation and dropped, so the list an
 * applicant sees is real and the documents reach nobody. The adapter's `uploadDocument` and the API's
 * `POST /applications/{id}/documents` exist but have no caller: forwarding has to happen as each file
 * arrives, which needs an application id before there is a submitted application to attach one to. See
 * "Remaining before this plan closes" in `docs/plans/01-walking-skeleton.md`.
 */
export interface HeldFile {
  /** Opaque id, so a remove link identifies a file without putting its name in a URL. */
  id: string;
  name: string;
  mimeType: string;
  size: number;
  /** The api's reference for the stored document. Set only by an upload that stored it; none does yet. */
  documentId?: string;
}

/**
 * `unreadable` is not produced by `checkUpload` — it is what the body parser reports when the multipart
 * body itself could not be read, for a reason that is neither a size nor a count. Named so those causes
 * are not reported as a size problem, which sends the applicant off to shrink a file that was never too
 * big. See `src/security/parse-multipart.ts`.
 */
export type UploadRejection = "too-many-files" | "too-large" | "disallowed-type" | "empty" | "unreadable";
