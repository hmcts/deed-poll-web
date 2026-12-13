import type { PageDefinition, UploadRejection } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { type UploadPageCopy, uploadPage } from "./upload-page.js";

const ID = "secondupload";
const FIELD = "secondupload_multiupload_1";
const OTHER_FIELD = "ajuploadsupporting_multiupload_1";
const PAGE: PageDefinition = {
  id: ID,
  path: "/secondupload",
  backLink: "/ajyourself",
  fields: [{ name: FIELD, type: "multiupload", required: true }],
  next: () => "/next",
  title: "Upload a second thing"
};
const COPY: UploadPageCopy = {
  title: "Upload a second thing",
  body: { filesHeading: "Files you have added", quality: "Clear images only" },
  remaining: (count) => `${count} left`,
  rejections: {
    "too-large": "too large",
    "disallowed-type": "wrong type",
    "too-many-files": "too many",
    empty: "choose one",
    unreadable: "unreadable"
  }
};
const PDF = { fieldname: `answers[${FIELD}]`, originalname: "consent.pdf", mimetype: "application/pdf", size: 2048 };

describe("uploadPage", () => {
  it("should hold a file posted under its own field name, and redirect back to its own page", async () => {
    const { req, res, redirect } = context();
    req.files = [PDF];

    const responded = await post(req, res);

    expect(responded).toBe(true);
    expect(redirect).toHaveBeenCalledWith(303, "/secondupload");
    expect(held(req, FIELD)).toEqual([expect.objectContaining({ name: "consent.pdf" })]);
    expect(held(req, OTHER_FIELD)).toBeUndefined();
  });

  it("should not take a file posted under another page's field name", async () => {
    const { req, res, render } = context();
    req.files = [{ ...PDF, fieldname: `answers[${OTHER_FIELD}]` }];
    req.body = { intent: "upload" };

    await post(req, res);

    expect(held(req, FIELD)).toBeUndefined();
    expect(model(render).errors).toEqual([{ text: "choose one", href: `#${FIELD}` }]);
  });

  it("should withdraw a held file from its own field", async () => {
    const { req, res, redirect } = context();
    req.files = [PDF];
    await post(req, res);
    const [file] = held(req, FIELD) ?? [];
    req.files = [];
    req.body = { remove: file.id };

    await post(req, res);

    expect(redirect).toHaveBeenLastCalledWith(303, "/secondupload");
    expect(held(req, FIELD)).toEqual([]);
  });

  it("should refuse a disallowed type with an error anchored to its own field", async () => {
    const { req, res, render, redirect } = context();
    req.files = [{ ...PDF, originalname: "payload.exe", mimetype: "application/x-msdownload" }];

    await post(req, res);

    expect(redirect).not.toHaveBeenCalled();
    const view = model(render);
    expect(view.errors).toEqual([{ text: "wrong type", href: `#${FIELD}` }]);
    expect(view.remainingText).toBe("10 left");
    expect(view.quality).toBe("Clear images only");
  });

  it("should refuse a body the parser could not read, in this page's copy", async () => {
    const { req, res, render } = context();
    req.uploadRejection = "unreadable";

    await post(req, res);

    expect(model(render).errors).toEqual([{ text: "unreadable", href: `#${FIELD}` }]);
  });

  it("should fall through to validate and continue when nothing is attached, withdrawn or asked for", async () => {
    const { req, res, render, redirect } = context();

    const responded = await post(req, res);

    expect(responded).toBe(false);
    expect(render).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it("should give the template the body copy and the remaining count, never the title", () => {
    const view = uploadPage<UploadPageCopy>(ID, FIELD).view?.({ state: { answers: {} } as never, page: PAGE, copy: COPY });

    expect(view).toMatchObject({ files: [], remaining: 10, remainingText: "10 left", filesHeading: "Files you have added" });
    expect(view).not.toHaveProperty("title");
  });
});

function post(req: TestRequest, res: Response): boolean | Promise<boolean> {
  return uploadPage<UploadPageCopy>(ID, FIELD).post?.({ req, res, page: PAGE, copy: COPY }) ?? false;
}

function context() {
  const render = vi.fn();
  const redirect = vi.fn();
  const req = { session: {}, body: {}, query: {}, files: [] } as unknown as TestRequest;
  const res = { render, redirect, locals: {} } as unknown as Response;
  return { req, res, render, redirect };
}

function held(req: TestRequest, field: string): { id: string; name: string }[] | undefined {
  return (req.session as unknown as { deedPollJourney?: { uploads?: Record<string, { id: string; name: string }[]> } }).deedPollJourney?.uploads?.[field];
}

function model(render: ReturnType<typeof vi.fn>): ViewModel {
  return render.mock.calls.at(-1)?.[1] as ViewModel;
}

interface OfferedPart {
  fieldname: string;
  originalname: string;
  mimetype: string;
  size: number;
}

type TestRequest = Request & { files: OfferedPart[]; uploadRejection?: UploadRejection };

interface ViewModel {
  errors: { text: string; href: string }[];
  remainingText: string;
  quality: string;
}
