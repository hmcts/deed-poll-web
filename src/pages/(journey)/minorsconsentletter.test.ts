import { deleteDocument, uploadDocument } from "@hmcts/deed-poll-api-client";
import { getJourney, setApplicationId } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./minorsconsentletter.js";

const FIELD = "minorsconsentletter_multiupload_1";
const PATH = "/minorsconsentletter";
const LETTER = {
  fieldname: `answers[${FIELD}]`,
  originalname: "minor-consent-letter.pdf",
  mimetype: "application/pdf",
  size: 2048,
  buffer: Buffer.alloc(2048)
};

vi.mock("@hmcts/deed-poll-api-client");

const DRAFT_ID = "0b9f6d1e-2c3a-4b5d-8e7f-901234567890";

// As in `ajuploadsupporting.test.ts`, the parsed multipart body is put on the request, which is what
// `security/parse-multipart.ts` leaves behind before any page runs.

describe("minorsconsentletter page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // The api stores whatever it is sent, and names it by the file, so ten uploads are ten documents.
    vi.mocked(uploadDocument).mockImplementation(async (_id, upload) => ({
      ok: true,
      data: { id: `doc-${upload.name}`, field: upload.field, name: upload.name, mimeType: upload.mimeType, sizeBytes: upload.bytes.length }
    }));
    vi.mocked(deleteDocument).mockResolvedValue({ ok: true, data: undefined });
  });

  it("should render the consent letter copy and the remaining-count line", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe("Minor's letter of consent");
    expect(view.intro).toContain("a minor who is aged 16 or 17");
    expect(view.witness).toContain("not a relative of the minor");
    expect(view.wholeLetter).toContain("you must upload every page");
    expect(view.naming).toBe("Include 'Minor consent letter' in the name of the documents.");
    expect(view.remainingText).toBe("You can add 10 more files (maximum 7MB per file)");
    expect(view.hasUpload).toBe(true);
    expect(view.fields[0]).toMatchObject({ type: "multiupload", label: "Upload a file" });
  });

  it("should go back to /minorsdateofbirthandstatus", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).backLink).toBe("/minorsdateofbirthandstatus");
  });

  it("should upload an attached consent letter to the api under the minor's field and redirect back to this page", async () => {
    const { req, res, render, redirect } = context();
    withFile(req, LETTER);

    await POST(req, res, vi.fn());
    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith(303, PATH);
    expect(uploads(req)).toEqual([expect.objectContaining({ name: "minor-consent-letter.pdf", mimeType: "application/pdf", size: 2048 })]);
    expect(uploadDocument).toHaveBeenCalledWith(DRAFT_ID, expect.objectContaining({ field: FIELD }), "citizen-token", expect.anything());
    expect(model(render).remainingText).toBe("You can add 9 more files (maximum 7MB per file)");
  });

  it("should accept a letter scanned as a TIFF, one of the five types the api stores", async () => {
    const { req, res, redirect } = context();
    withFile(req, { ...LETTER, originalname: "minor-consent-letter.tiff", mimetype: "image/tiff" });

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith(303, PATH);
    expect(uploads(req)).toHaveLength(1);
  });

  it("should refuse a letter sent as RTF before it reaches the api, which does not store it", async () => {
    const { req, res, render, redirect } = context();
    withFile(req, { ...LETTER, originalname: "minor-consent-letter.rtf", mimetype: "text/rtf" });

    await POST(req, res, vi.fn());

    expect(uploadDocument).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([{ text: "The file must be a PDF, JPG, PNG, TIFF or Word (.docx) file", href: `#${FIELD}` }]);
  });

  it("should remove a held consent letter", async () => {
    const { req, res, redirect } = context();
    withFile(req, LETTER);
    await POST(req, res, vi.fn());
    const held = uploads(req) ?? [];
    req.files = [];
    req.body = { remove: held[0].id };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenLastCalledWith(303, PATH);
    expect(uploads(req)).toEqual([]);
  });

  it("should refuse Continue when no consent letter is held", async () => {
    const { req, res, render, redirect } = context();

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([{ text: "Select a file to upload", href: `#${FIELD}` }]);
  });

  it("should continue to /ajnationality once a consent letter is held, though the POST carries none", async () => {
    const { req, res, redirect } = context();
    withFile(req, LETTER);
    await POST(req, res, vi.fn());
    req.files = [];

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenLastCalledWith("/ajnationality");
  });

  it("should render Welsh where it exists, with the page structure intact", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.fields[0]).toMatchObject({ label: "Uwchlwytho ffeil" });
    expect(view.remainingText).toBe("Gallwch ychwanegu 10 ffeil arall (uchafswm o 7MB fesul ffeil)");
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

function withFile(req: TestRequest, file: OfferedPart): void {
  req.files = [file];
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

type TestRequest = Request & { files: OfferedPart[] };

interface ViewModel {
  title: string;
  intro: string;
  witness: string;
  wholeLetter: string;
  naming: string;
  backLink: string | null;
  hasUpload: boolean;
  remainingText: string;
  errors: { text: string; href: string }[];
  fields: { type: string; label?: string }[];
}
