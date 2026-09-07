/**
 * Server-side upload rules.
 *
 * The spec (journey-map.md §6) records the captured service's multiupload validation as:
 *
 *   { required, multiupload, max_files: "10", max_size: "7340032", virus_scan: true,
 *     accept: [ … 13 MIME types … ] }
 *
 * All of it is enforced HERE, on the server. The `accept` attribute on a file input is a
 * client-side hint only — a crafted request ignores it entirely, so a check that relies on it
 * enforces nothing. Integrity tests I-2/I-3 assert the limits are stated on the page; this
 * module is what makes them true.
 *
 * Files are held in memory and never written to disk in Phase 2. Phase 3 decides storage;
 * until then only metadata reaches the session, so an abandoned application leaves no file
 * behind. That also caps exposure: a rejected file is discarded before anything persists.
 */

/** 7MB, exactly as the spec records it. */
export const MAX_FILE_BYTES = 7_340_032;

/** Ten files per field, matching `max_files`. */
export const MAX_FILES = 10;

/**
 * Accepted MIME types, transcribed from the spec's `accept` list.
 *
 * Deliberately wider than the page's visible copy, which advertises only PDF, JPG/PNG and
 * Word — journey-map.md §6 notes that discrepancy in the captured service. The list is
 * reproduced faithfully rather than narrowed to the copy: rejecting a spreadsheet the real
 * service accepts would be a regression against the spec, and the copy is the thing to fix.
 */
export const ACCEPTED_MIME_TYPES: readonly string[] = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.spreadsheet',
  'application/rtf',
  'application/csv',
  'text/csv',
  'text/plain',
];

/**
 * Magic-byte signatures for the binary types we accept, so a file's DECLARED content type can be
 * checked against what it actually contains.
 *
 * Why this exists: an `.exe` renamed and declared `application/pdf` was accepted and listed as
 * evidence — verified in adversarial review of Phase 2. Declared-MIME checking alone is
 * defensible while nothing persists (the bytes are inert and never served back), but Phase 3
 * introduces storage, and at that point an unscanned file with a lying content type sits in
 * storage headed for a caseworker's desktop.
 *
 * This is the cheap 80%. It is NOT virus scanning: the spec records `virus_scan: true` and that
 * remains unimplemented — see DECISIONS.md D9, which makes it an explicit Phase 3 item rather
 * than an unticked spec line.
 *
 * Text-based types (CSV, plain text, RTF) have no reliable signature and are deliberately absent;
 * they are checked by declared type only, which is acceptable because they cannot carry an
 * executable payload the way a mislabelled binary can.
 */
const MAGIC_BYTES: Record<string, readonly number[][]> = {
  'application/pdf': [[0x25, 0x50, 0x44, 0x46]], // %PDF
  'image/jpeg': [[0xff, 0xd8, 0xff]],
  'image/png': [[0x89, 0x50, 0x4e, 0x47]],
  // Legacy Office (.doc, .xls) share the OLE2 compound-file header.
  'application/msword': [[0xd0, 0xcf, 0x11, 0xe0]],
  'application/vnd.ms-excel': [[0xd0, 0xcf, 0x11, 0xe0]],
  // Modern Office and OpenDocument are ZIP containers.
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': [
    [0x50, 0x4b, 0x03, 0x04],
  ],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': [
    [0x50, 0x4b, 0x03, 0x04],
  ],
  'application/vnd.oasis.opendocument.text': [[0x50, 0x4b, 0x03, 0x04]],
  'application/vnd.oasis.opendocument.spreadsheet': [[0x50, 0x4b, 0x03, 0x04]],
};

/**
 * Does the file's content match its declared type?
 *
 * Returns true when we have no signature for the declared type (text formats), so the check can
 * only ever reject a positively-contradicted file — never a merely unrecognised one.
 */
export function contentMatchesDeclaredType(
  mimeType: string,
  buffer: Buffer | undefined,
): boolean {
  const signatures = MAGIC_BYTES[mimeType];
  if (!signatures || !buffer || buffer.length === 0) return true;
  return signatures.some((sig) =>
    sig.every((byte, i) => buffer[i] === byte),
  );
}

/** Extensions shown to the applicant, for error messages that name what IS allowed. */
const FRIENDLY_TYPES = 'PDF, JPG, PNG, Word, Excel, OpenDocument, RTF, CSV or plain text';

/** What the session stores about an accepted file. Never the bytes. */
export interface UploadedFileMeta {
  originalName: string;
  mimeType: string;
  sizeBytes: number;
}

/** A file as it arrives from multer's memory storage. */
export interface IncomingFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer?: Buffer;
}

export interface UploadCheck {
  accepted: UploadedFileMeta[];
  /** One message per rejected file, ready for the error summary. */
  errors: string[];
}

function mb(bytes: number): string {
  return `${Math.round(bytes / 1024 / 1024)}MB`;
}

/**
 * Validate incoming files against the spec's rules, given how many are already held.
 *
 * Partial acceptance is deliberate: a batch where one file is too large should not discard the
 * others, and the applicant is told precisely which failed and why. Naming the offending file
 * matters — "one of your files is too large" is unactionable when ten were selected.
 */
export function checkUploads(
  incoming: readonly IncomingFile[],
  alreadyHeld: number,
): UploadCheck {
  const accepted: UploadedFileMeta[] = [];
  const errors: string[] = [];

  for (const file of incoming) {
    const name = file.originalname || 'Your file';

    // Count against the cap as we go, so a batch cannot exceed it by arriving at once.
    if (alreadyHeld + accepted.length >= MAX_FILES) {
      errors.push(
        `You can upload a maximum of ${MAX_FILES} files. ${name} was not uploaded.`,
      );
      continue;
    }

    if (file.size > MAX_FILE_BYTES) {
      errors.push(`${name} must be smaller than ${mb(MAX_FILE_BYTES)}.`);
      continue;
    }

    // An empty file is almost always a failed selection or a truncated upload, and would
    // otherwise be accepted as valid evidence.
    if (file.size === 0) {
      errors.push(`${name} is empty. Check the file and try again.`);
      continue;
    }

    if (!ACCEPTED_MIME_TYPES.includes(file.mimetype)) {
      errors.push(`${name} must be a ${FRIENDLY_TYPES} file.`);
      continue;
    }

    // The declared type is allowed — but does the content agree? A renamed executable declaring
    // itself a PDF passes the check above and would otherwise be stored as evidence.
    if (!contentMatchesDeclaredType(file.mimetype, file.buffer)) {
      errors.push(
        `${name} does not appear to be the type of file its name suggests. ` +
          'Check the file and try again.',
      );
      continue;
    }

    accepted.push({
      originalName: name,
      mimeType: file.mimetype,
      sizeBytes: file.size,
    });
  }

  return { accepted, errors };
}

/**
 * How many more files the applicant may add.
 *
 * The captured service renders a REMAINING count ("You can add 9 more files") rather than the
 * static cap — see journey-map.md §6, where an earlier draft of the spec recorded this
 * incorrectly as "up to 10 files".
 */
export function remainingSlots(held: number): number {
  return Math.max(0, MAX_FILES - held);
}
