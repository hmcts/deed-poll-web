import type { Request, Response } from "express";
import multer from "multer";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "./ajuploadsupporting.js";

const FIELD = "ajuploadsupporting_multiupload_1";
const PDF = { fieldname: `answers[${FIELD}]`, originalname: "birth-certificate.pdf", mimetype: "application/pdf", size: 2048 };

/**
 * Stand in for multipart parsing, so these tests exercise the page's decisions rather than busboy.
 *
 * The middleware reads what the test put on the request: `testFiles` for a parsed upload, `testError`
 * for the abort multer raises when a stream exceeds `limits.fileSize` — which is the only way an
 * oversized file reaches the handler, and so the case most worth being able to reproduce.
 */
vi.mock("multer", () => {
  class MulterError extends Error {
    constructor(public code: string) {
      super(code);
    }
  }

  const factory = () => ({
    any:
      () =>
      (req: Record<string, unknown>, _res: unknown, next: (error?: unknown) => void): void => {
        req.files = req.testFiles ?? [];
        next(req.testError);
      }
  });

  return { default: Object.assign(factory, { memoryStorage: () => ({}), MulterError }) };
});

describe("ajuploadsupporting page", () => {
  it("should state the file-count and size limits, as the integrity suite requires", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.remainingText).toBe("You can add 10 more files (maximum 7MB per file)");
    expect(view.fields[0]).toMatchObject({ type: "multiupload", label: "Upload your supporting documents" });
  });

  it("should offer an accept list rather than accepting anything", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const accept = model(render).fields[0].accept ?? "";
    expect(accept).toContain("application/pdf");
    expect(accept).not.toContain("*");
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
    expect(model(render).errors).toEqual([{ text: "The file must be a PDF, JPG, PNG or Word document", href: `#${FIELD}` }]);
    expect(uploads(req)).toBeUndefined();
  });

  it("should refuse an oversized file as a form error rather than a server error", async () => {
    // multer aborts the stream at the limit, so an oversized file only ever arrives as an error. Left
    // unmapped it becomes a 500 — a server error page for an ordinary mistake on a service that asks
    // people to photograph documents.
    const { req, res, render, redirect } = context();
    withError(req, new multer.MulterError("LIMIT_FILE_SIZE"));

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
    req.testFiles = [];

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledTimes(1);
    expect(model(render).errors).toEqual([{ text: "Select a file to upload", href: `#${FIELD}` }]);
  });

  it("should withdraw a held file so a document attached by mistake can be corrected", async () => {
    const { req, res, redirect } = context();
    withFile(req, PDF);
    await POST(req, res, vi.fn());
    const held = uploads(req) ?? [];
    req.testFiles = [];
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

  it("should continue to the declaration once a file is held, though the POST carries none", async () => {
    const { req, res, redirect } = context();
    withFile(req, PDF);
    await POST(req, res, vi.fn());
    req.testFiles = [];

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenLastCalledWith("/ajconsent");
  });

  it("should render Welsh copy when the locale is cy", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe("Uwchlwythwch eich dogfennau ategol");
    expect(view.remainingText).toBe("Gallwch ychwanegu 10 ffeil arall (uchafswm o 7MB fesul ffeil)");
  });
});

function context(locals: Record<string, unknown> = {}) {
  const render = vi.fn();
  const redirect = vi.fn();
  const req = { session: {}, body: {}, query: {}, testFiles: [] } as unknown as TestRequest;
  const res = { render, redirect, locals } as unknown as Response;
  return { req, res, render, redirect };
}

function withFile(req: TestRequest, file: OfferedPart): void {
  req.testFiles = [file];
  req.testError = undefined;
  req.body = {};
}

function withError(req: TestRequest, error: Error): void {
  req.testFiles = [];
  req.testError = error;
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
}

type TestRequest = Request & { testFiles: OfferedPart[]; testError?: Error };

interface ViewModel {
  title: string;
  hasUpload: boolean;
  remainingText: string;
  files: { id: string; name: string; sizeMb: string }[];
  errors: { text: string; href: string }[];
  fields: { type: string; label?: string; accept?: string }[];
}
