import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "./consentlettertolodgeonbehalfofanadult.js";

const FIELD = "consentlettertolodgeonbehalfofanadult_multiupload_1";
const PATH = "/consentlettertolodgeonbehalfofanadult";
const LETTER = { fieldname: `answers[${FIELD}]`, originalname: "consent-letter.pdf", mimetype: "application/pdf", size: 2048 };

// As in `ajuploadsupporting.test.ts`, the parsed multipart body is put on the request, which is what
// `security/parse-multipart.ts` leaves behind before any page runs.

describe("consentlettertolodgeonbehalfofanadult page", () => {
  it("should render the consent letter copy and the remaining-count line", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe("Consent letter");
    expect(view.intro).toContain("a consent letter signed by the applicant");
    expect(view.wholeLetter).toContain("you must upload every page");
    expect(view.naming).toBe("Include 'Consent letter' in the name of the documents.");
    expect(view.remainingText).toBe("You can add 10 more files (maximum 7MB per file)");
    expect(view.hasUpload).toBe(true);
    expect(view.fields[0]).toMatchObject({ type: "multiupload", label: "Upload a file" });
  });

  it("should go back to /ajyourself", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).backLink).toBe("/ajyourself");
  });

  it("should hold an attached consent letter under its own field and redirect back to this page", async () => {
    const { req, res, render, redirect } = context();
    withFile(req, LETTER);

    await POST(req, res, vi.fn());
    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith(303, PATH);
    expect(uploads(req)).toEqual([expect.objectContaining({ name: "consent-letter.pdf", mimeType: "application/pdf", size: 2048 })]);
    expect(model(render).remainingText).toBe("You can add 9 more files (maximum 7MB per file)");
  });

  it("should accept a letter sent as text/rtf, as the spec requires of this page", async () => {
    const { req, res, redirect } = context();
    withFile(req, { ...LETTER, originalname: "consent-letter.rtf", mimetype: "text/rtf" });

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith(303, PATH);
    expect(uploads(req)).toHaveLength(1);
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

  it("should continue to /legalrepresentative once a consent letter is held, though the POST carries none", async () => {
    const { req, res, redirect } = context();
    withFile(req, LETTER);
    await POST(req, res, vi.fn());
    req.files = [];

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenLastCalledWith("/legalrepresentative");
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
  const req = { session: {}, body: {}, query: {}, files: [] } as unknown as TestRequest;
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
}

type TestRequest = Request & { files: OfferedPart[] };

interface ViewModel {
  title: string;
  intro: string;
  wholeLetter: string;
  naming: string;
  backLink: string | null;
  hasUpload: boolean;
  remainingText: string;
  errors: { text: string; href: string }[];
  fields: { type: string; label?: string }[];
}
