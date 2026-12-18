import { deleteDocument, uploadDocument } from "@hmcts/deed-poll-api-client";
import { getJourney, setApplicationId, type UploadRejection } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./ajuploadsupporting.js";

const FIELD = "ajuploadsupporting_multiupload_1";
const PDF = { fieldname: `answers[${FIELD}]`, originalname: "birth-certificate.pdf", mimetype: "application/pdf", size: 2048, buffer: Buffer.alloc(2048) };

vi.mock("@hmcts/deed-poll-api-client");

const DRAFT_ID = "0b9f6d1e-2c3a-4b5d-8e7f-901234567890";

/**
 * The parsed body arrives on the request: `security/parse-multipart.ts` runs before any page, because the
 * CSRF token is a field of the same multipart body and has to be checked first. These tests therefore put
 * `files` and `uploadRejection` on the request, which is exactly what that middleware leaves behind — and
 * `parse-multipart.test.ts` proves it does, over real HTTP with real files.
 */

describe("ajuploadsupporting page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // The api stores whatever it is sent, and names it by the file, so ten uploads are ten documents.
    vi.mocked(uploadDocument).mockImplementation(async (_id, upload) => ({
      ok: true,
      data: { id: `doc-${upload.name}`, field: upload.field, name: upload.name, mimeType: upload.mimeType, sizeBytes: upload.bytes.length }
    }));
    vi.mocked(deleteDocument).mockResolvedValue({ ok: true, data: undefined });
  });

  it("should state the file-count and size limits, as the integrity suite requires", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.remainingText).toBe("You can add 10 more files (maximum 7MB per file)");
    // The label is NOT the page heading: the h1 is the page title, above the guidance and the file list.
    // As the legend it landed after three `<h2>`s, because the base template renders it inside the form.
    expect(view.fields[0]).toMatchObject({ type: "multiupload", label: "Upload a file", legendIsPageHeading: false });
  });

  it("should no longer tell the citizen they will need to choose their files again, now the api keeps them", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(JSON.stringify(model(render))).not.toContain("choose your files again");
  });

  it("should offer an accept list rather than accepting anything", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const accept = model(render).fields[0].accept ?? "";
    expect(accept.split(",")).toEqual([
      "application/pdf",
      "image/jpeg",
      "image/png",
      "image/tiff",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    ]);
  });

  it("should name the five accepted types in its format line", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).formats).toBe("You can upload PDF, JPG, PNG, TIFF or Word (.docx) files.");
  });

  it("should render the api's storage limit in this page's copy, never the api's text", async () => {
    vi.mocked(uploadDocument).mockResolvedValue({
      ok: false,
      error: { kind: "conflict", status: 409, message: "draft over 140MB", code: "DOCUMENT_LIMIT_DRAFT" }
    });
    const { req, res, render, redirect } = context();
    withFile(req, PDF);

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([
      {
        text: "You have uploaded as much as you can for your applications. Remove a file you do not need, or delete an application you are not using.",
        href: `#${FIELD}`
      }
    ]);
    expect(uploads(req)).toBeUndefined();
  });

  it("should keep a file listed, with an error, when the api could not delete it", async () => {
    vi.mocked(deleteDocument).mockResolvedValue({ ok: false, error: { kind: "unavailable", status: 503, message: "m" } });
    const { req, res, render } = context();
    withFile(req, PDF);
    await POST(req, res, vi.fn());
    const held = uploads(req) ?? [];
    req.files = [];
    req.body = { remove: held[0].id };

    await POST(req, res, vi.fn());

    expect(model(render).errors).toEqual([{ text: "We could not remove the file. Try again.", href: `#${FIELD}` }]);
    expect(uploads(req)).toHaveLength(1);
  });

  it("should tell the template the form must be multipart, derived from the field", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).hasUpload).toBe(true);
  });

  it("should hold an accepted file and redirect back, so a reload does not attach it twice", async () => {
    const { req, res, redirect } = context();
    withFile(req, PDF);

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith(303, "/ajuploadsupporting");
    expect(uploads(req)).toEqual([expect.objectContaining({ name: "birth-certificate.pdf", mimeType: "application/pdf", size: 2048 })]);
  });

  it("should list a held file with its size, and decrement the remaining count", async () => {
    const { req, res, render } = context();
    withFile(req, PDF);
    await POST(req, res, vi.fn());

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.files).toEqual([expect.objectContaining({ name: "birth-certificate.pdf", sizeMb: "0.0" })]);
    expect(view.remainingText).toBe("You can add 9 more files (maximum 7MB per file)");
  });

  it("should refuse a disallowed MIME type with an error summary, never a redirect", async () => {
    const { req, res, render, redirect } = context();
    withFile(req, { ...PDF, originalname: "payload.exe", mimetype: "application/x-msdownload", size: 2 });

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([{ text: "The file must be a PDF, JPG, PNG, TIFF or Word (.docx) file", href: `#${FIELD}` }]);
    expect(uploads(req)).toBeUndefined();
  });

  it("should refuse an oversized file as a form error rather than a server error", async () => {
    // An oversized file never arrives as a file: multer aborts the stream at the limit, and the parsing
    // middleware hands the page a rejection instead. Left unrendered it would be a 500 — a server error
    // page for an ordinary mistake on a service that asks people to photograph documents.
    const { req, res, render, redirect } = context();
    withRejection(req, "too-large");

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([{ text: "The file must be smaller than 7MB", href: `#${FIELD}` }]);
  });

  it("should refuse an eleventh file", async () => {
    const { req, res, render, redirect } = context();
    for (let n = 0; n < 10; n += 1) {
      withFile(req, { ...PDF, originalname: `page-${n}.pdf` });
      await POST(req, res, vi.fn());
    }
    withFile(req, { ...PDF, originalname: "page-11.pdf" });

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledTimes(10);
    expect(model(render).errors).toEqual([{ text: "You cannot add any more files. Remove one to add another.", href: `#${FIELD}` }]);
  });

  it('should refuse "Upload file" pressed with nothing chosen, rather than silently continuing', async () => {
    const { req, res, render, redirect } = context();
    withFile(req, PDF);
    await POST(req, res, vi.fn());
    req.body = { intent: "upload" };
    req.files = [];

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledTimes(1);
    expect(model(render).errors).toEqual([{ text: "Select a file to upload", href: `#${FIELD}` }]);
  });

  it("should withdraw a held file so a document attached by mistake can be corrected", async () => {
    const { req, res, redirect } = context();
    withFile(req, PDF);
    await POST(req, res, vi.fn());
    const held = uploads(req) ?? [];
    req.files = [];
    req.body = { remove: held[0].id };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenLastCalledWith(303, "/ajuploadsupporting");
    expect(uploads(req)).toEqual([]);
  });

  it("should refuse Continue when the service holds no file", async () => {
    const { req, res, render, redirect } = context();

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([{ text: "Select a file to upload", href: `#${FIELD}` }]);
  });

  it("should continue to the court-consideration question once a file is held, though the POST carries none", async () => {
    const { req, res, redirect } = context();
    withFile(req, PDF);
    await POST(req, res, vi.fn());
    req.files = [];

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenLastCalledWith("/courtconsideration");
  });

  it("should keep the change marker on the redirect, so a summary change link still returns to the summary", async () => {
    const { req, res, redirect } = context();
    // Arrived from `/check-answers?change=1`: the GET recorded the pending return target.
    req.query = { change: "1" };
    await GET(req, res, vi.fn());

    withFile(req, PDF);
    await POST(req, res, vi.fn());

    // Without the marker the FOLLOWING get clears `returnTo`, and Continue marched the applicant through
    // the rest of the tail instead of back to the summary. This is the only page whose POST redirects to
    // itself, so it is the only page that has to re-state it.
    expect(redirect).toHaveBeenLastCalledWith(303, "/ajuploadsupporting?change=1");

    const held = uploads(req) ?? [];
    req.files = [];
    req.body = { remove: held[0].id };
    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenLastCalledWith(303, "/ajuploadsupporting?change=1");
  });

  it("should render Welsh copy when the locale is cy", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe("Uwchlwythwch eich dogfennau ategol");
    expect(view.remainingText).toBe("Gallwch ychwanegu 10 ffeil arall (uchafswm o 7MB fesul ffeil)");
  });
});

describe("ajuploadsupporting Back link", () => {
  // Both content pages are on each trail, the wrong one visited last, so only the route walk gives the right answer.
  const MINOR_INFO = "/supporting-documents-if-applying-to-change-the-name-of-a-minor";
  const ADULT_INFO = "/ajuploadsupportinginfo";

  it("should go back to the minor's supporting documents page on a minor journey", async () => {
    const { req, res, render } = trailContext({ journeytype_radios_1: "Minor", minorsmaritalstatus_radios_1: "No" }, [MINOR_INFO, ADULT_INFO]);

    await GET(req, res, vi.fn());

    expect(model(render).backLink).toBe(MINOR_INFO);
  });

  it("should go back to the adult supporting documents page on an adult journey", async () => {
    const { req, res, render } = trailContext({ journeytype_radios_1: "Adult", ajyourself_radios_1: "Yes, I am changing my own name" }, [
      ADULT_INFO,
      MINOR_INFO
    ]);

    await GET(req, res, vi.fn());

    expect(model(render).backLink).toBe(ADULT_INFO);
  });
});

function context(locals: Record<string, unknown> = {}) {
  const render = vi.fn();
  const redirect = vi.fn();
  const req = { session: { citizenSignIn: { citizen: { accessToken: "citizen-token" } } }, body: {}, query: {}, files: [] } as unknown as TestRequest;
  setApplicationId(getJourney(req.session), DRAFT_ID);
  const res = { render, redirect, locals } as unknown as Response;
  return { req, res, render, redirect };
}

/** A journey with no draft at the api yet, holding `answers` and the `visited` trail. */
function trailContext(answers: Record<string, unknown>, visited: string[]) {
  const render = vi.fn();
  const redirect = vi.fn();
  const req = {
    session: {
      citizenSignIn: { citizen: { accessToken: "citizen-token" } },
      deedPollJourney: { answers: { ...answers, ajnationality_radios_1: "British citizen", naturalisation_radios_1: "Yes" }, visited }
    },
    body: {},
    query: {},
    files: []
  } as unknown as TestRequest;
  const res = { render, redirect, locals: {} } as unknown as Response;
  return { req, res, render, redirect };
}

function withFile(req: TestRequest, file: OfferedPart): void {
  req.files = [file];
  req.uploadRejection = undefined;
  req.body = {};
}

function withRejection(req: TestRequest, rejection: UploadRejection): void {
  req.files = [];
  req.uploadRejection = rejection;
  req.body = {};
}

function uploads(req: TestRequest): { id: string; name: string }[] | undefined {
  return (req.session as unknown as { deedPollJourney?: { uploads?: Record<string, { id: string; name: string }[]> } }).deedPollJourney?.uploads?.[FIELD];
}

/** The view model handed to Nunjucks by the most recent render. */
function model(render: ReturnType<typeof vi.fn>): ViewModel {
  return render.mock.calls.at(-1)?.[1] as ViewModel;
}

interface OfferedPart {
  fieldname: string;
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

type TestRequest = Request & { files: OfferedPart[]; uploadRejection?: UploadRejection };

interface ViewModel {
  title: string;
  backLink: string | null;
  formats: string;
  hasUpload: boolean;
  remainingText: string;
  files: { id: string; name: string; sizeMb: string }[];
  errors: { text: string; href: string }[];
  fields: { type: string; label?: string; accept?: string }[];
}
