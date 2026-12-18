import { deleteDocument, uploadDocument } from "@hmcts/deed-poll-api-client";
import { getJourney, setApplicationId } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./courtconsiderationdocuments.js";

const FIELD = "courtconsiderationdocuments_multiupload_1";
const PATH = "/courtconsiderationdocuments";
const REPORT = {
  fieldname: `answers[${FIELD}]`,
  originalname: "police-report.pdf",
  mimetype: "application/pdf",
  size: 2048,
  buffer: Buffer.alloc(2048)
};

vi.mock("@hmcts/deed-poll-api-client");

const DRAFT_ID = "0b9f6d1e-2c3a-4b5d-8e7f-901234567890";

// As in `ajuploadsupporting.test.ts`, the parsed multipart body is put on the request, which is what
// `security/parse-multipart.ts` leaves behind before any page runs.

describe("courtconsiderationdocuments page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(uploadDocument).mockImplementation(async (_id, upload) => ({
      ok: true,
      data: { id: `doc-${upload.name}`, field: upload.field, name: upload.name, mimeType: upload.mimeType, sizeBytes: upload.bytes.length }
    }));
    vi.mocked(deleteDocument).mockResolvedValue({ ok: true, data: undefined });
  });

  it("should render the evidence copy, the optional hint and the remaining-count line", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe("Upload evidence for your request to the court");
    expect(view.intro).toBe(
      "Upload anything that supports what you have told us, for example a court order, a police report or a letter from a support worker."
    );
    expect(view.remainingText).toBe("You can add 10 more files (maximum 7MB per file)");
    expect(view.hasUpload).toBe(true);
    expect(view.fields[0]).toMatchObject({
      type: "multiupload",
      label: "Upload a file",
      hint: "This is optional. You can continue without uploading anything."
    });
  });

  it("should go back to /courtconsideration", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).backLink).toBe("/courtconsideration");
  });

  it("should speak of the minor on the minor route", async () => {
    const { req, res, render } = context({}, { journeytype_radios_1: "Minor" });

    await GET(req, res, vi.fn());

    expect(model(render).intro).toBe(
      "Upload anything that supports what you have told us about the minor, for example a court order, a police report or a letter from a support worker."
    );
  });

  it("should upload an attached file to the api under the evidence field and redirect back to this page", async () => {
    const { req, res, render, redirect } = context();
    withFile(req, REPORT);

    await POST(req, res, vi.fn());
    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith(303, PATH);
    expect(uploadDocument).toHaveBeenCalledWith(DRAFT_ID, expect.objectContaining({ field: FIELD }), "citizen-token", expect.anything());
    expect(uploads(req)).toEqual([expect.objectContaining({ name: "police-report.pdf", documentId: "doc-police-report.pdf" })]);
    expect(model(render).files).toEqual([expect.objectContaining({ name: "police-report.pdf" })]);
    expect(model(render).remainingText).toBe("You can add 9 more files (maximum 7MB per file)");
  });

  it("should remove a held file at the api and forget it here", async () => {
    const { req, res, redirect } = context();
    withFile(req, REPORT);
    await POST(req, res, vi.fn());
    const held = uploads(req) ?? [];
    req.files = [];
    req.body = { remove: held[0].id };

    await POST(req, res, vi.fn());

    expect(deleteDocument).toHaveBeenCalledWith(DRAFT_ID, "doc-police-report.pdf", "citizen-token", expect.anything());
    expect(redirect).toHaveBeenLastCalledWith(303, PATH);
    expect(uploads(req)).toEqual([]);
  });

  it("should refuse a file type the api does not store before it reaches the api", async () => {
    const { req, res, render, redirect } = context();
    withFile(req, { ...REPORT, originalname: "report.rtf", mimetype: "text/rtf" });

    await POST(req, res, vi.fn());

    expect(uploadDocument).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([{ text: "The file must be a PDF, JPG, PNG, TIFF or Word (.docx) file", href: `#${FIELD}` }]);
  });

  it("should continue to /ajconsent with no file held and count the page as visited", async () => {
    const { req, res, redirect } = context();

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenLastCalledWith("/ajconsent");
    expect(getJourney(req.session).visited).toContain(PATH);
  });

  it("should refuse Upload file pressed with nothing chosen rather than continue", async () => {
    const { req, res, render, redirect } = context();
    req.body = { intent: "upload" };

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([{ text: "Select a file to upload", href: `#${FIELD}` }]);
  });

  it("should render Welsh where it exists, with the page structure intact", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.fields[0]).toMatchObject({ label: "Uwchlwytho ffeil" });
    expect(view.remainingText).toBe("Gallwch ychwanegu 10 ffeil arall (uchafswm o 7MB fesul ffeil)");
  });
});

function context(locals: Record<string, unknown> = {}, answers: Record<string, unknown> = {}) {
  const render = vi.fn();
  const redirect = vi.fn();
  const req = {
    session: { citizenSignIn: { citizen: { accessToken: "citizen-token" } }, deedPollJourney: { answers, visited: [], uploads: {} } },
    body: {},
    query: {},
    files: []
  } as unknown as TestRequest;
  setApplicationId(getJourney(req.session), DRAFT_ID);
  const res = { render, redirect, locals } as unknown as Response;
  return { req, res, render, redirect };
}

function withFile(req: TestRequest, file: OfferedPart): void {
  req.files = [file];
  req.body = {};
}

function uploads(req: TestRequest): { id: string; name: string }[] | undefined {
  return getJourney(req.session).uploads?.[FIELD];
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

type TestRequest = Request & { files: OfferedPart[] };

interface ViewModel {
  title: string;
  intro: string;
  backLink: string | null;
  hasUpload: boolean;
  remainingText: string;
  files: { name: string }[];
  errors: { text: string; href: string }[];
  fields: { type: string; label?: string; hint?: string }[];
}
