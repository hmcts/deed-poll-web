import { type ApiError, deleteDocument, uploadDocument } from "@hmcts/deed-poll-api-client";
import { getJourney, type PageDefinition, setApplicationId, type UploadRejection } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { respondToDraftFailure } from "./draft-failure.js";
import { openDraftUploads } from "./draft-session.js";
import { type UploadPageCopy, uploadPage } from "./upload-page.js";

vi.mock("@hmcts/deed-poll-api-client");
vi.mock("./draft-failure.js", () => ({ respondToDraftFailure: vi.fn(async () => undefined) }));

const ID = "secondupload";
const FIELD = "secondupload_multiupload_1";
const OTHER_FIELD = "ajuploadsupporting_multiupload_1";
const DRAFT_ID = "0b9f6d1e-2c3a-4b5d-8e7f-901234567890";
const DOCUMENT_ID = "doc-1";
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
    unreadable: "unreadable",
    "unreadable-content": "could not be checked",
    "storage-limit": "storage limit",
    "upload-unavailable": "not taking files"
  },
  removeFailed: "could not remove"
};
const PDF = {
  fieldname: `answers[${FIELD}]`,
  originalname: "consent-of-jane-smith.pdf",
  mimetype: "application/pdf",
  size: 2048,
  buffer: Buffer.from("%PDF-1.7")
};
const STORED = { id: DOCUMENT_ID, field: FIELD, name: PDF.originalname, mimeType: "application/pdf", sizeBytes: 2048 };

describe("uploadPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(uploadDocument).mockResolvedValue({ ok: true, data: STORED });
    vi.mocked(deleteDocument).mockResolvedValue({ ok: true, data: undefined });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("attaching a file", () => {
    it("should send the bytes, name, type and field to the open draft and hold the api's id as a stored file", async () => {
      const { req, res, redirect } = context();
      req.files = [PDF];

      const responded = await post(req, res);

      expect(responded).toBe(true);
      expect(uploadDocument).toHaveBeenCalledWith(
        DRAFT_ID,
        { field: FIELD, name: PDF.originalname, mimeType: "application/pdf", bytes: PDF.buffer },
        "citizen-token",
        expect.anything()
      );
      expect(redirect).toHaveBeenCalledWith(303, "/secondupload");
      expect(held(req, FIELD)).toEqual([{ id: DOCUMENT_ID, documentId: DOCUMENT_ID, name: PDF.originalname, mimeType: "application/pdf", size: 2048 }]);
      expect(held(req, OTHER_FIELD)).toBeUndefined();
    });

    it("should not take a file posted under another page's field name", async () => {
      const { req, res, render } = context();
      req.files = [{ ...PDF, fieldname: `answers[${OTHER_FIELD}]` }];
      req.body = { intent: "upload" };

      await post(req, res);

      expect(uploadDocument).not.toHaveBeenCalled();
      expect(held(req, FIELD)).toBeUndefined();
      expect(model(render).errors).toEqual([{ text: "choose one", href: `#${FIELD}` }]);
    });

    it.each([
      ["a legacy Word document", "statement.doc", "application/msword"],
      ["a spreadsheet", "statement.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
      ["an executable", "payload.exe", "application/x-msdownload"]
    ])("should refuse %s here, before any api call", async (_case, originalname, mimetype) => {
      const { req, res, render, redirect } = context();
      req.files = [{ ...PDF, originalname, mimetype }];

      await post(req, res);

      expect(uploadDocument).not.toHaveBeenCalled();
      expect(redirect).not.toHaveBeenCalled();
      const view = model(render);
      expect(view.errors).toEqual([{ text: "wrong type", href: `#${FIELD}` }]);
      expect(view.remainingText).toBe("10 left");
      expect(view.quality).toBe("Clear images only");
    });

    it.each<[string, ApiError, string]>([
      ["400 DOCUMENT_TYPE", { kind: "validation", status: 400, message: "m", code: "DOCUMENT_TYPE" }, "wrong type"],
      ["400 DOCUMENT_TOO_LARGE", { kind: "validation", status: 400, message: "m", code: "DOCUMENT_TOO_LARGE" }, "too large"],
      ["400 DOCUMENT_EMPTY", { kind: "validation", status: 400, message: "m", code: "DOCUMENT_EMPTY" }, "choose one"],
      ["400 DOCUMENT_CONTENT", { kind: "validation", status: 400, message: "m", code: "DOCUMENT_CONTENT" }, "could not be checked"],
      ["409 DOCUMENT_LIMIT_FIELD", { kind: "conflict", status: 409, message: "m", code: "DOCUMENT_LIMIT_FIELD" }, "too many"],
      ["409 DOCUMENT_LIMIT_DRAFT", { kind: "conflict", status: 409, message: "m", code: "DOCUMENT_LIMIT_DRAFT" }, "storage limit"],
      ["409 DOCUMENT_LIMIT_CITIZEN", { kind: "conflict", status: 409, message: "m", code: "DOCUMENT_LIMIT_CITIZEN" }, "storage limit"],
      ["409 DOCUMENT_CAPACITY", { kind: "conflict", status: 409, message: "m", code: "DOCUMENT_CAPACITY" }, "not taking files"],
      ["409 OPERATION_REUSED", { kind: "conflict", status: 409, message: "m", code: "OPERATION_REUSED" }, "not taking files"],
      ["503", { kind: "unavailable", status: 503, message: "m", code: "DOCUMENT_UPLOAD_UNAVAILABLE" }, "not taking files"],
      ["a timeout", { kind: "timeout", message: "m" }, "not taking files"],
      ["an unreachable api", { kind: "unavailable", message: "m" }, "not taking files"],
      ["a 400 with no code", { kind: "validation", status: 400, message: "m" }, "not taking files"],
      ["a 413", { kind: "too-large", status: 413, message: "m" }, "too large"],
      ["a broken response", { kind: "invalid-response", status: 201, message: "m" }, "not taking files"]
    ])("should render %s as its copy, anchored to the input, and hold nothing", async (_case, error, text) => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      vi.mocked(uploadDocument).mockResolvedValue({ ok: false, error });
      const { req, res, render, redirect } = context();
      req.files = [PDF];

      await post(req, res);

      expect(redirect).not.toHaveBeenCalled();
      expect(render).toHaveBeenCalledTimes(1);
      expect(model(render).errors).toEqual([{ text, href: `#${FIELD}` }]);
      expect(model(render).fields[0].errorMessage).toEqual({ text });
      expect(held(req, FIELD)).toBeUndefined();
    });

    it("should read the api's list after a timeout, and show a file the api stored anyway as attached", async () => {
      vi.mocked(uploadDocument).mockResolvedValue({ ok: false, error: { kind: "timeout", message: "m" } });
      vi.mocked(openDraftUploads).mockImplementationOnce(async ({ session }) => {
        getJourney(session).uploads = {
          [FIELD]: [{ id: DOCUMENT_ID, documentId: DOCUMENT_ID, name: PDF.originalname, mimeType: "application/pdf", size: 2048 }]
        };
        return { ok: true };
      });
      const { req, res, render, redirect } = context();
      req.files = [PDF];

      await post(req, res);

      expect(openDraftUploads).toHaveBeenCalledWith(req);
      expect(redirect).toHaveBeenCalledWith(303, "/secondupload");
      expect(render).not.toHaveBeenCalled();
      expect(held(req, FIELD)).toEqual([expect.objectContaining({ id: DOCUMENT_ID })]);
    });

    it("should refuse with the list as the api holds it when the re-read finds no new file for this field", async () => {
      vi.mocked(uploadDocument).mockResolvedValue({ ok: false, error: { kind: "timeout", message: "m" } });
      const kept = { id: "doc-0", documentId: "doc-0", name: "earlier.pdf", mimeType: "application/pdf", size: 1024 };
      vi.mocked(openDraftUploads).mockImplementationOnce(async ({ session }) => {
        getJourney(session).uploads = { [FIELD]: [kept], [OTHER_FIELD]: [{ ...kept, id: "doc-9", documentId: "doc-9" }] };
        return { ok: true };
      });
      const { req, res, render, redirect } = context();
      getJourney(req.session).uploads = { [FIELD]: [kept] };
      req.files = [PDF];

      await post(req, res);

      expect(redirect).not.toHaveBeenCalled();
      expect(model(render).errors).toEqual([{ text: "not taking files", href: `#${FIELD}` }]);
      expect(model(render).files.map((file) => file.id)).toEqual(["doc-0"]);
    });

    it("should leave the files unknown and show the draft failure when that list cannot be read either", async () => {
      vi.mocked(uploadDocument).mockResolvedValue({ ok: false, error: { kind: "unavailable", message: "ECONNRESET" } });
      vi.mocked(openDraftUploads).mockResolvedValueOnce({ ok: false, failure: "unavailable" });
      const { req, res, render } = context();
      getJourney(req.session).uploads = { [FIELD]: [] };
      req.files = [PDF];

      await post(req, res);

      expect(respondToDraftFailure).toHaveBeenCalledWith("unavailable", req, res);
      expect(render).not.toHaveBeenCalled();
      expect(getJourney(req.session).uploads).toBeUndefined();
    });

    it.each<[string, ApiError]>([
      ["a coded refusal", { kind: "validation", status: 400, message: "m", code: "DOCUMENT_TYPE" }],
      ["a storage limit", { kind: "conflict", status: 409, message: "m", code: "DOCUMENT_LIMIT_DRAFT" }],
      ["a 413", { kind: "too-large", status: 413, message: "m" }],
      ["uploads switched off", { kind: "unavailable", status: 503, message: "m", code: "DOCUMENT_UPLOAD_UNAVAILABLE" }]
    ])("should not read the list again after %s, which says nothing was stored", async (_case, error) => {
      vi.mocked(uploadDocument).mockResolvedValue({ ok: false, error });
      const { req, res } = context();
      req.files = [PDF];

      await post(req, res);

      expect(openDraftUploads).not.toHaveBeenCalled();
    });

    it("should log an undocumented refusal by kind and code only, never the file name or an id", async () => {
      const logged = captureConsole();
      vi.mocked(uploadDocument).mockResolvedValue({
        ok: false,
        error: { kind: "unknown", status: 418, message: `refused ${PDF.originalname} on ${DRAFT_ID}` }
      });
      const { req, res } = context();
      req.files = [PDF];

      await post(req, res);

      expect(logged()).toEqual(["upload refused: unknown"]);
    });

    it("should write no file name to any log line, whatever the outcome", async () => {
      const logged = captureConsole();
      for (const error of [
        { kind: "unknown", status: 418, message: PDF.originalname },
        { kind: "conflict", status: 409, message: PDF.originalname },
        { kind: "timeout", message: PDF.originalname }
      ] satisfies ApiError[]) {
        vi.mocked(uploadDocument).mockResolvedValueOnce({ ok: false, error });
        const { req, res } = context();
        req.files = [PDF];
        await post(req, res);
      }
      const { req, res } = context();
      req.files = [PDF];
      await post(req, res);

      for (const line of logged()) {
        expect(line).not.toContain(PDF.originalname);
        expect(line).not.toContain(DRAFT_ID);
        expect(line).not.toContain(DOCUMENT_ID);
      }
    });

    it("should end the session when the api says the citizen's bearer is no longer good", async () => {
      vi.mocked(uploadDocument).mockResolvedValue({ ok: false, error: { kind: "unauthorized", status: 401, message: "m" } });
      const { req, res, render } = context();
      req.files = [PDF];

      await post(req, res);

      expect(respondToDraftFailure).toHaveBeenCalledWith("session-over", req, res);
      expect(render).not.toHaveBeenCalled();
      expect(held(req, FIELD)).toBeUndefined();
    });

    it("should forget the draft and show it is gone when the api no longer has it", async () => {
      vi.mocked(uploadDocument).mockResolvedValue({ ok: false, error: { kind: "not-found", status: 404, message: "m" } });
      const { req, res, render } = context();
      req.files = [PDF];

      await post(req, res);

      expect(respondToDraftFailure).toHaveBeenCalledWith("gone", req, res);
      expect(getJourney(req.session).applicationId).toBeUndefined();
      expect(render).not.toHaveBeenCalled();
      expect(held(req, FIELD)).toBeUndefined();
    });

    it("should treat a session with no open draft as over, and send nothing", async () => {
      const { req, res } = context({ hasDraft: false });
      req.files = [PDF];

      await post(req, res);

      expect(uploadDocument).not.toHaveBeenCalled();
      expect(respondToDraftFailure).toHaveBeenCalledWith("session-over", req, res);
    });

    it("should refuse a body the parser could not read, in this page's copy", async () => {
      const { req, res, render } = context();
      req.uploadRejection = "unreadable";

      await post(req, res);

      expect(uploadDocument).not.toHaveBeenCalled();
      expect(model(render).errors).toEqual([{ text: "unreadable", href: `#${FIELD}` }]);
    });
  });

  describe("withdrawing a file", () => {
    it("should delete the file at the api and forget it after a 204", async () => {
      const { req, res, redirect } = await withHeldFile();

      await post(req, res);

      expect(deleteDocument).toHaveBeenCalledWith(DRAFT_ID, DOCUMENT_ID, "citizen-token", expect.anything());
      expect(redirect).toHaveBeenLastCalledWith(303, "/secondupload");
      expect(held(req, FIELD)).toEqual([]);
    });

    it("should forget the file after a 404, which is a file the api no longer holds", async () => {
      vi.mocked(deleteDocument).mockResolvedValue({ ok: false, error: { kind: "not-found", status: 404, message: "m" } });
      const { req, res, redirect } = await withHeldFile();

      await post(req, res);

      expect(redirect).toHaveBeenLastCalledWith(303, "/secondupload");
      expect(held(req, FIELD)).toEqual([]);
    });

    it.each<[string, ApiError]>([
      ["a 503", { kind: "unavailable", status: 503, message: "m" }],
      ["a timeout", { kind: "timeout", message: "m" }],
      ["a broken response", { kind: "invalid-response", status: 200, message: "m" }]
    ])("should keep the file listed with an error after %s", async (_case, error) => {
      vi.mocked(deleteDocument).mockResolvedValue({ ok: false, error });
      const { req, res, render, redirect } = await withHeldFile();

      await post(req, res);

      expect(redirect).toHaveBeenCalledTimes(1);
      expect(model(render).errors).toEqual([{ text: "could not remove", href: `#${FIELD}` }]);
      expect(model(render).files).toEqual([expect.objectContaining({ id: DOCUMENT_ID })]);
      expect(held(req, FIELD)).toHaveLength(1);
    });

    it("should end the session when the delete answers 401", async () => {
      vi.mocked(deleteDocument).mockResolvedValue({ ok: false, error: { kind: "unauthorized", status: 401, message: "m" } });
      const { req, res } = await withHeldFile();

      await post(req, res);

      expect(respondToDraftFailure).toHaveBeenCalledWith("session-over", req, res);
      expect(held(req, FIELD)).toHaveLength(1);
    });

    it("should forget a held file that never reached the api without calling it", async () => {
      const { req, res, redirect } = context();
      getJourney(req.session).uploads = { [FIELD]: [{ id: "legacy", name: "old.pdf", mimeType: "application/pdf", size: 1 }] };
      req.body = { remove: "legacy" };

      await post(req, res);

      expect(deleteDocument).not.toHaveBeenCalled();
      expect(redirect).toHaveBeenCalledWith(303, "/secondupload");
      expect(held(req, FIELD)).toEqual([]);
    });

    it("should treat removing a stored file with no open draft as the session over, and keep the file", async () => {
      const { req, res } = context({ hasDraft: false });
      getJourney(req.session).uploads = { [FIELD]: [{ id: DOCUMENT_ID, documentId: DOCUMENT_ID, name: "a.pdf", mimeType: "application/pdf", size: 1 }] };
      req.body = { remove: DOCUMENT_ID };

      await post(req, res);

      expect(deleteDocument).not.toHaveBeenCalled();
      expect(respondToDraftFailure).toHaveBeenCalledWith("session-over", req, res);
      expect(held(req, FIELD)).toHaveLength(1);
    });

    it("should ignore an id it does not hold without calling the api", async () => {
      const { req, res, redirect } = context();
      req.body = { remove: "not-held" };

      await post(req, res);

      expect(deleteDocument).not.toHaveBeenCalled();
      expect(redirect).toHaveBeenCalledWith(303, "/secondupload");
    });
  });

  describe("loading the held files", () => {
    it("should read the api's list when the session has no record of the files", async () => {
      const { req } = context();

      const loaded = await load(req);

      expect(loaded).toEqual({ ok: true });
      expect(openDraftUploads).toHaveBeenCalledWith(req);
    });

    it("should report a failed read rather than draw an empty list", async () => {
      const { req } = context();
      vi.mocked(openDraftUploads).mockResolvedValueOnce({ ok: false, failure: "unavailable" });

      const loaded = await load(req);

      expect(loaded).toEqual({ ok: false, failure: "unavailable" });
    });

    it("should not read the list again when the session already holds the files", async () => {
      const { req } = context();
      getJourney(req.session).uploads = {};

      const loaded = await load(req);

      expect(loaded).toEqual({ ok: true });
      expect(openDraftUploads).not.toHaveBeenCalled();
    });
  });

  it("should fall through to validate and continue when nothing is attached, withdrawn or asked for", async () => {
    const { req, res, render, redirect } = context();

    const responded = await post(req, res);

    expect(responded).toBe(false);
    expect(render).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it("should give the template the body copy and the remaining count, never the title", () => {
    const view = uploadPage<UploadPageCopy>(FIELD).view?.({ state: { answers: {} } as never, page: PAGE, copy: COPY });

    expect(view).toMatchObject({ files: [], remaining: 10, remainingText: "10 left", filesHeading: "Files you have added" });
    expect(view).not.toHaveProperty("title");
  });
});

function post(req: TestRequest, res: Response): boolean | Promise<boolean> {
  return uploadPage<UploadPageCopy>(FIELD).post?.({ req, res, page: PAGE, copy: COPY }) ?? false;
}

function load(req: TestRequest) {
  return uploadPage<UploadPageCopy>(FIELD).load?.(req);
}

function context({ hasDraft = true }: { hasDraft?: boolean } = {}) {
  const render = vi.fn();
  const redirect = vi.fn();
  const req = { session: { citizenSignIn: { citizen: { accessToken: "citizen-token" } } }, body: {}, query: {}, files: [] } as unknown as TestRequest;
  if (hasDraft) setApplicationId(getJourney(req.session), DRAFT_ID);
  const res = { render, redirect, locals: {} } as unknown as Response;
  return { req, res, render, redirect };
}

async function withHeldFile() {
  const ctx = context();
  ctx.req.files = [PDF];
  await post(ctx.req, ctx.res);
  ctx.req.files = [];
  ctx.req.body = { remove: DOCUMENT_ID };
  return ctx;
}

/** Every line written to the console from here on, as one string per call. */
function captureConsole(): () => string[] {
  const spies = (["log", "info", "warn", "error", "debug"] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => undefined));
  return () => spies.flatMap((spy) => spy.mock.calls.map((args) => args.map(String).join(" ")));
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
  buffer: Buffer;
}

type TestRequest = Request & { files: OfferedPart[]; uploadRejection?: UploadRejection };

interface ViewModel {
  errors: { text: string; href: string }[];
  fields: { errorMessage?: { text: string } }[];
  files: { id: string }[];
  remainingText: string;
  quality: string;
}
