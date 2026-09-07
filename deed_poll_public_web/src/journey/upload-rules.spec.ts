/**
 * Server-side upload rules. These are the checks an `accept` attribute cannot make.
 */
import {
  ACCEPTED_MIME_TYPES,
  checkUploads,
  IncomingFile,
  MAX_FILE_BYTES,
  MAX_FILES,
  remainingSlots,
} from './upload-rules';

const file = (over: Partial<IncomingFile> = {}): IncomingFile => ({
  originalname: 'evidence.pdf',
  mimetype: 'application/pdf',
  size: 1024,
  ...over,
});

describe('checkUploads', () => {
  it('accepts a valid PDF', () => {
    const r = checkUploads([file()], 0);
    expect(r.errors).toEqual([]);
    expect(r.accepted).toEqual([
      { originalName: 'evidence.pdf', mimeType: 'application/pdf', sizeBytes: 1024 },
    ]);
  });

  it('stores metadata only, never the bytes', () => {
    // A real PDF header, since content is now checked against the declared type.
    const r = checkUploads([file({ buffer: Buffer.from('%PDF-1.4') })], 0);
    expect(Object.keys(r.accepted[0] as object).sort()).toEqual([
      'mimeType',
      'originalName',
      'sizeBytes',
    ]);
  });

  it.each(ACCEPTED_MIME_TYPES)('accepts %s', (mime) => {
    // No buffer, so the content check passes by design — this test is about the allowlist.
    expect(
      checkUploads([file({ mimetype: mime, buffer: undefined })], 0).errors,
    ).toEqual([]);
  });

  it.each([
    'application/x-msdownload',
    'application/zip',
    'text/html',
    'image/svg+xml',
    'application/x-sh',
  ])('rejects %s', (mime) => {
    // An `accept` attribute is a client hint; a crafted request ignores it entirely.
    const r = checkUploads([file({ mimetype: mime })], 0);
    expect(r.accepted).toEqual([]);
    expect(r.errors[0]).toMatch(/must be a .* file/);
  });

  it('rejects a file over 7MB', () => {
    const r = checkUploads([file({ size: MAX_FILE_BYTES + 1 })], 0);
    expect(r.accepted).toEqual([]);
    expect(r.errors[0]).toMatch(/smaller than 7MB/);
  });

  it('accepts a file exactly at the limit', () => {
    expect(checkUploads([file({ size: MAX_FILE_BYTES })], 0).errors).toEqual([]);
  });

  it('rejects an empty file', () => {
    // Almost always a failed selection or truncated upload — would otherwise pass as evidence.
    const r = checkUploads([file({ size: 0 })], 0);
    expect(r.errors[0]).toMatch(/is empty/);
  });

  it('names the offending file so the applicant knows which one failed', () => {
    const r = checkUploads(
      [file({ originalname: 'huge-scan.pdf', size: MAX_FILE_BYTES + 1 })],
      0,
    );
    expect(r.errors[0]).toContain('huge-scan.pdf');
  });

  it('accepts the good files in a mixed batch and reports only the bad ones', () => {
    // Partial acceptance: one oversized file must not discard the rest.
    const r = checkUploads(
      [
        file({ originalname: 'ok-1.pdf' }),
        file({ originalname: 'too-big.pdf', size: MAX_FILE_BYTES + 1 }),
        file({ originalname: 'ok-2.pdf' }),
        file({ originalname: 'bad-type.exe', mimetype: 'application/x-msdownload' }),
      ],
      0,
    );
    expect(r.accepted.map((f) => f.originalName)).toEqual(['ok-1.pdf', 'ok-2.pdf']);
    expect(r.errors).toHaveLength(2);
  });

  it(`rejects the ${MAX_FILES + 1}th file when none are held yet`, () => {
    const batch = Array.from({ length: MAX_FILES + 1 }, (_, i) =>
      file({ originalname: `f${i}.pdf` }),
    );
    const r = checkUploads(batch, 0);
    expect(r.accepted).toHaveLength(MAX_FILES);
    expect(r.errors[0]).toMatch(new RegExp(`maximum of ${MAX_FILES} files`));
  });

  it('counts files already held against the cap', () => {
    // A batch must not be able to exceed the cap by arriving all at once.
    const r = checkUploads([file(), file()], MAX_FILES - 1);
    expect(r.accepted).toHaveLength(1);
    expect(r.errors).toHaveLength(1);
  });

  it('rejects everything once the cap is reached', () => {
    const r = checkUploads([file()], MAX_FILES);
    expect(r.accepted).toEqual([]);
    expect(r.errors).toHaveLength(1);
  });

  it('handles an empty batch without error', () => {
    expect(checkUploads([], 0)).toEqual({ accepted: [], errors: [] });
  });

  it('falls back to a generic name when the filename is missing', () => {
    const r = checkUploads([file({ originalname: '', size: 0 })], 0);
    expect(r.errors[0]).toMatch(/^Your file/);
  });
});

describe('content vs declared type', () => {
  it('accepts a PDF whose bytes really are a PDF', () => {
    const r = checkUploads(
      [file({ buffer: Buffer.from('%PDF-1.4 body') })],
      0,
    );
    expect(r.errors).toEqual([]);
  });

  it('rejects an executable declaring itself a PDF', () => {
    // Verified live in adversarial review: this was accepted and listed as evidence.
    const r = checkUploads(
      [
        file({
          originalname: 'invoice.pdf',
          mimetype: 'application/pdf',
          buffer: Buffer.from([0x4d, 0x5a, 0x90, 0x00]), // MZ — a Windows executable
        }),
      ],
      0,
    );
    expect(r.accepted).toEqual([]);
    expect(r.errors[0]).toMatch(/does not appear to be the type/);
  });

  it('rejects a PNG declaring itself a JPEG', () => {
    const r = checkUploads(
      [
        file({
          mimetype: 'image/jpeg',
          buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
        }),
      ],
      0,
    );
    expect(r.accepted).toEqual([]);
  });

  it('accepts a text file, which has no reliable signature', () => {
    // Text formats are checked by declared type only — they cannot carry an executable payload
    // the way a mislabelled binary can, so the absence of a signature must not reject them.
    const r = checkUploads(
      [file({ mimetype: 'text/plain', buffer: Buffer.from('just words') })],
      0,
    );
    expect(r.errors).toEqual([]);
  });

  it('accepts a file with no buffer at all, rather than rejecting the unknown', () => {
    // The check can only ever reject a positively-contradicted file.
    expect(checkUploads([file({ buffer: undefined })], 0).errors).toEqual([]);
  });

  it('accepts a modern Word document by its ZIP signature', () => {
    const r = checkUploads(
      [
        file({
          mimetype:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          buffer: Buffer.from([0x50, 0x4b, 0x03, 0x04]),
        }),
      ],
      0,
    );
    expect(r.errors).toEqual([]);
  });
});

describe('remainingSlots', () => {
  it('reports the full cap when nothing is held', () => {
    expect(remainingSlots(0)).toBe(MAX_FILES);
  });

  it('decrements as files are held', () => {
    // The captured service shows a remaining count, not the static cap.
    expect(remainingSlots(1)).toBe(MAX_FILES - 1);
    expect(remainingSlots(MAX_FILES)).toBe(0);
  });

  it('never reports a negative count', () => {
    expect(remainingSlots(MAX_FILES + 5)).toBe(0);
  });
});
