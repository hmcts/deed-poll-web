import { describe, expect, it } from "vitest";
import { emptyJourney } from "./answer-store.js";
import {
  ALLOWED_UPLOAD_MIME_TYPES,
  addUpload,
  checkUpload,
  hasUnstoredUpload,
  heldUploadCounts,
  heldUploads,
  isStored,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_FILES,
  removeUpload
} from "./uploads.js";

const FIELD = "ajuploadsupporting_multiupload_1";

describe("the upload limits", () => {
  it("should be the captured values, because the caseworker system downstream expects them", () => {
    expect(MAX_UPLOAD_BYTES).toBe(7_340_032);
    expect(MAX_UPLOAD_FILES).toBe(10);
  });

  it("should allowlist rather than blocklist, so an unlisted type is refused by default", () => {
    expect(ALLOWED_UPLOAD_MIME_TYPES).toContain("application/pdf");
    expect(ALLOWED_UPLOAD_MIME_TYPES).not.toContain("application/x-msdownload");
  });
});

describe("checkUpload", () => {
  it("should accept a PDF within the size limit", () => {
    expect(checkUpload({ name: "birth-certificate.pdf", mimeType: "application/pdf", size: 1024 }, 0)).toBeNull();
  });

  it("should refuse a file one byte over the limit", () => {
    // The `accept` attribute and any client-side size check are hints a crafted request ignores, so
    // this is the only place the limit exists.
    expect(checkUpload({ name: "huge.pdf", mimeType: "application/pdf", size: MAX_UPLOAD_BYTES + 1 }, 0)).toBe("too-large");
  });

  it("should accept a file exactly on the limit", () => {
    expect(checkUpload({ name: "big.pdf", mimeType: "application/pdf", size: MAX_UPLOAD_BYTES }, 0)).toBeNull();
  });

  it("should accept each of the five types the api stores", () => {
    for (const mimeType of [
      "application/pdf",
      "image/jpeg",
      "image/png",
      "image/tiff",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    ]) {
      expect(checkUpload({ name: "evidence", mimeType, size: 10 }, 0)).toBeNull();
    }
  });

  it("should refuse the types the captured service took but the api does not store", () => {
    for (const mimeType of ["application/msword", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/rtf", "text/plain"]) {
      expect(checkUpload({ name: "evidence", mimeType, size: 10 }, 0)).toBe("disallowed-type");
    }
  });

  it("should refuse a disallowed MIME type", () => {
    expect(checkUpload({ name: "payload.exe", mimeType: "application/x-msdownload", size: 2 }, 0)).toBe("disallowed-type");
  });

  it("should refuse an eleventh file whatever it contains", () => {
    expect(checkUpload({ name: "eleven.pdf", mimeType: "application/pdf", size: 10 }, MAX_UPLOAD_FILES)).toBe("too-many-files");
  });

  it("should refuse the count before the contents, so an eleventh bad file reports the real blocker", () => {
    expect(checkUpload({ name: "payload.exe", mimeType: "application/x-msdownload", size: 2 }, MAX_UPLOAD_FILES)).toBe("too-many-files");
  });

  it("should refuse an empty file, which is what an unselected file input submits", () => {
    expect(checkUpload({ name: "", mimeType: "application/octet-stream", size: 0 }, 0)).toBe("empty");
  });
});

describe("the held-file store", () => {
  it("should hold nothing for a field that has had no upload", () => {
    const state = emptyJourney();

    expect(heldUploads(state, FIELD)).toEqual([]);
    expect(heldUploadCounts(state)).toEqual({});
  });

  it("should keep files in the order they were attached", () => {
    const state = emptyJourney();

    addUpload(state, FIELD, { id: "1", name: "first.pdf", mimeType: "application/pdf", size: 1 });
    addUpload(state, FIELD, { id: "2", name: "second.pdf", mimeType: "application/pdf", size: 2 });

    expect(heldUploads(state, FIELD).map((file) => file.name)).toEqual(["first.pdf", "second.pdf"]);
    expect(heldUploadCounts(state)).toEqual({ [FIELD]: 2 });
  });

  it("should forget a file by id, so an applicant can withdraw a document attached by mistake", () => {
    const state = emptyJourney();
    addUpload(state, FIELD, { id: "1", name: "first.pdf", mimeType: "application/pdf", size: 1 });
    addUpload(state, FIELD, { id: "2", name: "second.pdf", mimeType: "application/pdf", size: 2 });

    removeUpload(state, FIELD, "1");

    expect(heldUploads(state, FIELD).map((file) => file.id)).toEqual(["2"]);
  });

  it("should ignore an unknown id, because a double-clicked remove link is not an error", () => {
    const state = emptyJourney();
    addUpload(state, FIELD, { id: "1", name: "first.pdf", mimeType: "application/pdf", size: 1 });

    removeUpload(state, FIELD, "1");
    removeUpload(state, FIELD, "1");

    expect(heldUploads(state, FIELD)).toEqual([]);
  });

  it("should not touch a field it was not asked about", () => {
    const state = emptyJourney();
    addUpload(state, FIELD, { id: "1", name: "first.pdf", mimeType: "application/pdf", size: 1 });

    removeUpload(state, "consentlettertolodgeonbehalfofanadult_multiupload_1", "1");

    expect(heldUploads(state, FIELD)).toHaveLength(1);
  });
});

describe("isStored", () => {
  const FILE = { id: "1", name: "passport.pdf", mimeType: "application/pdf", size: 1 };

  it("should treat a file with a document id as stored", () => {
    expect(isStored({ ...FILE, documentId: "doc-1" })).toBe(true);
  });

  it("should treat a file with no document id, or an empty one, as unstored", () => {
    expect(isStored(FILE)).toBe(false);
    expect(isStored({ ...FILE, documentId: "" })).toBe(false);
  });
});

describe("hasUnstoredUpload", () => {
  const FILE = { id: "1", name: "passport.pdf", mimeType: "application/pdf", size: 1 };

  it("should find an unstored file held for any field, whatever the route", () => {
    const state = emptyJourney();
    state.uploads = { [FIELD]: [{ ...FILE, documentId: "doc-1" }], other_multiupload_1: [{ ...FILE, id: "2" }] };

    expect(hasUnstoredUpload(state)).toBe(true);
  });

  it("should pass when every held file is stored, or none is held", () => {
    const state = emptyJourney();
    expect(hasUnstoredUpload(state)).toBe(false);

    state.uploads = { [FIELD]: [{ ...FILE, documentId: "doc-1" }] };
    expect(hasUnstoredUpload(state)).toBe(false);
  });
});
