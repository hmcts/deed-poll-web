import { createDraft, getDraft, listDocuments, saveDraft } from "@hmcts/deed-poll-api-client";
import { emptyJourney, getJourney, pageForId } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  draftContentNotKept,
  isPostedForAnotherDraft,
  isPostedRevisionStale,
  openDraft,
  openDraftUploads,
  saveDraftPage,
  showDraftRevision
} from "./draft-session.js";

vi.unmock("./draft-session.js");
vi.mock("@hmcts/deed-poll-api-client");

const CONFIG = { baseUrl: "http://deed-poll-api.test" };
const TOKEN = "citizen-access-token";
const PAGE = pageForId("ajnewname");

describe("openDraft", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("should read the open draft into the journey, with the citizen's bearer", async () => {
    const req = request({ applicationId: "d-1" });
    vi.mocked(getDraft).mockResolvedValue({ ok: true, data: draft({ answers: { ajnewname_text_1: "Ada" }, progress: ["/ajnewname"] }) });

    const outcome = await openDraft(req, CONFIG);

    expect(outcome).toEqual({ ok: true });
    expect(getDraft).toHaveBeenCalledWith("d-1", TOKEN, CONFIG);
    expect(getJourney(req.session)).toMatchObject({ answers: { ajnewname_text_1: "Ada" }, visited: ["/ajnewname"] });
  });

  it("should call nothing when the citizen has no draft yet", async () => {
    const outcome = await openDraft(request({}), CONFIG);

    expect(outcome).toEqual({ ok: true });
    expect(getDraft).not.toHaveBeenCalled();
  });

  it("should report the session over when the api refuses the bearer", async () => {
    vi.mocked(getDraft).mockResolvedValue({ ok: false, error: { kind: "unauthorized", status: 401, message: "x" } });

    expect(await openDraft(request({ applicationId: "d-1" }), CONFIG)).toEqual({ ok: false, failure: "session-over" });
  });

  it("should forget the draft id when the api says the draft is gone", async () => {
    const req = request({ applicationId: "d-1", paymentHandedOver: { applicationId: "d-1", at: 1 } });
    vi.mocked(getDraft).mockResolvedValue({ ok: false, error: { kind: "not-found", status: 404, message: "x" } });

    const outcome = await openDraft(req, CONFIG);

    expect(outcome).toEqual({ ok: false, failure: "gone" });
    expect(getJourney(req.session).applicationId).toBeUndefined();
    expect(getJourney(req.session).paymentHandedOver).toBeUndefined();
  });

  it.each([
    [{ kind: "unavailable" }, "unavailable"],
    [{ kind: "timeout" }, "unavailable"],
    [{ kind: "auth", status: 403 }, "unavailable"],
    [{ kind: "unknown", status: 429 }, "unavailable"],
    [{ kind: "unknown", status: 500 }, "unavailable"]
  ] as const)("should never end the session for %j", async (error, failure) => {
    vi.mocked(getDraft).mockResolvedValue({ ok: false, error: { ...error, message: "x" } });

    expect(await openDraft(request({ applicationId: "d-1" }), CONFIG)).toEqual({ ok: false, failure });
  });
});

describe("openDraftUploads", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("should replace the held files with the api's list, grouped by field, each stored under the api's id", async () => {
    const req = request({ applicationId: "d-1" });
    getJourney(req.session).uploads = { ajuploadsupporting_multiupload_1: [{ id: "old", name: "gone.pdf", mimeType: "application/pdf", size: 1 }] };
    vi.mocked(listDocuments).mockResolvedValue({
      ok: true,
      data: [
        { id: "doc-1", field: "ajuploadsupporting_multiupload_1", name: "passport.pdf", mimeType: "application/pdf", sizeBytes: 10 },
        { id: "doc-2", field: "consentlettertolodgeonbehalfofanadult_multiupload_1", name: "consent.png", mimeType: "image/png", sizeBytes: 20 },
        { id: "doc-3", field: "ajuploadsupporting_multiupload_1", name: "deed.jpg", mimeType: "image/jpeg", sizeBytes: 30 }
      ]
    });

    const outcome = await openDraftUploads(req, CONFIG);

    expect(outcome).toEqual({ ok: true });
    expect(listDocuments).toHaveBeenCalledWith("d-1", TOKEN, CONFIG);
    expect(getJourney(req.session).uploads).toEqual({
      ajuploadsupporting_multiupload_1: [
        { id: "doc-1", documentId: "doc-1", name: "passport.pdf", mimeType: "application/pdf", size: 10 },
        { id: "doc-3", documentId: "doc-3", name: "deed.jpg", mimeType: "image/jpeg", size: 30 }
      ],
      consentlettertolodgeonbehalfofanadult_multiupload_1: [{ id: "doc-2", documentId: "doc-2", name: "consent.png", mimeType: "image/png", size: 20 }]
    });
  });

  it("should record an empty list as no files, which is a record of them", async () => {
    const req = request({ applicationId: "d-1" });
    vi.mocked(listDocuments).mockResolvedValue({ ok: true, data: [] });

    await openDraftUploads(req, CONFIG);

    expect(getJourney(req.session).uploads).toEqual({});
  });

  it("should call nothing when the citizen has no draft yet, or the application is filed", async () => {
    expect(await openDraftUploads(request({}), CONFIG)).toEqual({ ok: true });
    expect(await openDraftUploads(request({ applicationId: "d-1", reference: "KBDP2026-000123" }), CONFIG)).toEqual({ ok: true });
    expect(listDocuments).not.toHaveBeenCalled();
  });

  it.each([
    [{ kind: "unavailable" }, "unavailable"],
    [{ kind: "timeout" }, "unavailable"],
    [{ kind: "unknown", status: 500 }, "unavailable"],
    [{ kind: "unauthorized", status: 401 }, "session-over"],
    [{ kind: "not-found", status: 404 }, "gone"]
  ] as const)("should report %j as %s and leave the held files as they were, never empty", async (error, failure) => {
    const req = request({ applicationId: "d-1" });
    const held = { ajuploadsupporting_multiupload_1: [{ id: "doc-1", documentId: "doc-1", name: "a.pdf", mimeType: "application/pdf", size: 1 }] };
    getJourney(req.session).uploads = held;
    vi.mocked(listDocuments).mockResolvedValue({ ok: false, error: { ...error, message: "x" } });

    const outcome = await openDraftUploads(req, CONFIG);

    expect(outcome).toEqual({ ok: false, failure });
    expect(getJourney(req.session).uploads).toBe(held);
  });

  it("should leave a journey that never had a record of its files without one when the read fails", async () => {
    const req = request({ applicationId: "d-1" });
    vi.mocked(listDocuments).mockResolvedValue({ ok: false, error: { kind: "unavailable", message: "x" } });

    await openDraftUploads(req, CONFIG);

    expect(getJourney(req.session).uploads).toBeUndefined();
  });

  it("should report the session over when no citizen is signed in", async () => {
    const req = { session: { deedPollJourney: { ...emptyJourney(), applicationId: "d-1" } } } as unknown as Request;

    expect(await openDraftUploads(req, CONFIG)).toEqual({ ok: false, failure: "session-over" });
    expect(listDocuments).not.toHaveBeenCalled();
  });
});

describe("isPostedRevisionStale", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it.each([
    ["1", false],
    ["0", true],
    [undefined, false]
  ])("should report posted revision %s against a read revision of 1 as stale: %s", async (posted, stale) => {
    const req = request({ applicationId: "d-1" });
    req.body = posted === undefined ? {} : { _revision: posted, _draft: "d-1" };
    vi.mocked(getDraft).mockResolvedValue({ ok: true, data: draft() });
    await openDraft(req, CONFIG);

    expect(isPostedRevisionStale(req)).toBe(stale);
  });
});

describe("isPostedRevisionStale for a form rendered against another draft", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it.each([
    ["d-2", true],
    ["d-1", false],
    ["", true]
  ])("should report a post for draft %j with a matching revision, while d-1 is open, as stale: %s", async (postedDraft, stale) => {
    const req = request({ applicationId: "d-1" });
    req.body = { _revision: "1", _draft: postedDraft };
    vi.mocked(getDraft).mockResolvedValue({ ok: true, data: draft() });
    await openDraft(req, CONFIG);

    expect(isPostedRevisionStale(req)).toBe(stale);
  });
});

describe("isPostedForAnotherDraft while no draft is open", () => {
  it.each([
    ["", false],
    ["d-1", true],
    [undefined, false]
  ])("should report a post for draft %j as for another draft: %s", (postedDraft, isAnother) => {
    const req = request({});
    req.body = postedDraft === undefined ? {} : { _draft: postedDraft };

    expect(isPostedForAnotherDraft(req)).toBe(isAnother);
  });
});

describe("showDraftRevision", () => {
  it("should give a new application's form an empty draft id and no revision, so a draft opened since does not match it", () => {
    const req = request({});
    const res = { locals: {} } as unknown as Response;

    showDraftRevision(req, res);

    expect(res.locals).toEqual({ draftId: "" });
  });
});

describe("openDraft without a signed-in citizen", () => {
  it("should report the session over when a draft is open but no access token is held", async () => {
    const req = request({ applicationId: "d-1" });
    delete (req.session as unknown as Record<string, unknown>).citizenSignIn;

    expect(await openDraft(req, CONFIG)).toEqual({ ok: false, failure: "session-over" });
  });
});

describe("saveDraftPage", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("should create the draft on the first save and keep only its id", async () => {
    const req = request({ paymentHandedOver: { applicationId: "d-0", at: 1 } });
    getJourney(req.session).answers = { ajnewname_text_1: "Ada" };
    getJourney(req.session).visited = ["/ajnewname"];
    vi.mocked(createDraft).mockResolvedValue({ ok: true, data: draft({ id: "d-9" }) });

    const outcome = await saveDraftPage(req, PAGE, CONFIG);

    expect(outcome).toEqual({ ok: true });
    expect(createDraft).toHaveBeenCalledWith({ answers: { ajnewname_text_1: "Ada" }, progress: ["/ajnewname"], citizenship: null }, TOKEN, CONFIG);
    expect(getJourney(req.session).applicationId).toBe("d-9");
    expect(getJourney(req.session).paymentHandedOver).toBeUndefined();
  });

  it("should patch the page's fields with the revision just read, sending null for a field left blank", async () => {
    const req = request({ applicationId: "d-1" });
    vi.mocked(getDraft).mockResolvedValue({ ok: true, data: draft({ revision: 4, answers: { ajnewname_text_2: "Byron" } }) });
    await openDraft(req, CONFIG);
    const state = getJourney(req.session);
    delete state.answers.ajnewname_text_2;
    state.answers.ajnewname_text_1 = "Ada";
    vi.mocked(saveDraft).mockResolvedValue({ ok: true, data: draft({ revision: 5 }) });

    await saveDraftPage(req, PAGE, CONFIG);

    expect(saveDraft).toHaveBeenCalledWith(
      "d-1",
      expect.objectContaining({ revision: 4, answers: { ajnewname_text_1: "Ada", ajnewname_text_2: null, ajnewname_text_3: null } }),
      TOKEN,
      CONFIG
    );
  });

  it("should save against the revision the form was rendered with, so a window left open cannot overwrite a newer save", async () => {
    const req = request({ applicationId: "d-1" });
    vi.mocked(getDraft).mockResolvedValue({ ok: true, data: draft({ revision: 7 }) });
    await openDraft(req, CONFIG);
    req.body = { _revision: "4", _draft: "d-1" };
    vi.mocked(saveDraft).mockResolvedValue({ ok: false, error: { kind: "conflict", code: "STALE_REVISION", message: "x" } });

    const outcome = await saveDraftPage(req, PAGE, CONFIG);

    expect(saveDraft).toHaveBeenCalledWith("d-1", expect.objectContaining({ revision: 4 }), TOKEN, CONFIG);
    expect(outcome).toEqual({ ok: false, failure: "stale" });
  });

  it("should save nothing when the form of a new application is posted after a draft was opened in another tab", async () => {
    const req = request({ applicationId: "d-2" });
    vi.mocked(getDraft).mockResolvedValue({ ok: true, data: draft({ id: "d-2", revision: 4 }) });
    await openDraft(req, CONFIG);
    req.body = { _draft: "" };

    const outcome = await saveDraftPage(req, PAGE, CONFIG);

    expect(saveDraft).not.toHaveBeenCalled();
    expect(outcome).toEqual({ ok: false, failure: "stale" });
  });

  it("should save nothing when a form from before the draft field existed posts a revision without a draft", async () => {
    const req = request({ applicationId: "d-2" });
    vi.mocked(getDraft).mockResolvedValue({ ok: true, data: draft({ id: "d-2", revision: 4 }) });
    await openDraft(req, CONFIG);
    req.body = { _revision: "4" };

    const outcome = await saveDraftPage(req, PAGE, CONFIG);

    expect(saveDraft).not.toHaveBeenCalled();
    expect(outcome).toEqual({ ok: false, failure: "stale" });
  });

  it("should save nothing when the form was rendered against another draft than the one now open", async () => {
    const req = request({ applicationId: "d-2" });
    vi.mocked(getDraft).mockResolvedValue({ ok: true, data: draft({ id: "d-2", revision: 4 }) });
    await openDraft(req, CONFIG);
    req.body = { _revision: "4", _draft: "d-1" };

    const outcome = await saveDraftPage(req, PAGE, CONFIG);

    expect(saveDraft).not.toHaveBeenCalled();
    expect(outcome).toEqual({ ok: false, failure: "stale" });
  });

  it("should ignore a posted revision that is not a number", async () => {
    const req = request({ applicationId: "d-1" });
    vi.mocked(getDraft).mockResolvedValue({ ok: true, data: draft({ revision: 7 }) });
    await openDraft(req, CONFIG);
    req.body = { _revision: "7; drop" };
    vi.mocked(saveDraft).mockResolvedValue({ ok: true, data: draft({ revision: 8 }) });

    await saveDraftPage(req, PAGE, CONFIG);

    expect(saveDraft).toHaveBeenCalledWith("d-1", expect.objectContaining({ revision: 7 }), TOKEN, CONFIG);
  });

  it.each([
    [{ kind: "conflict", code: "STALE_REVISION" }, "stale"],
    [{ kind: "conflict", code: "TOO_MANY_DRAFTS" }, "too-many"],
    [{ kind: "conflict", code: "SOMETHING_ELSE" }, "unavailable"],
    [{ kind: "conflict" }, "unavailable"],
    [{ kind: "too-large", status: 413 }, "too-large"],
    [{ kind: "unauthorized", status: 401 }, "session-over"],
    [{ kind: "not-found", status: 404 }, "gone"],
    [{ kind: "timeout" }, "unavailable"],
    [{ kind: "unavailable" }, "unavailable"]
  ] as const)("should map a failed save of %j to %s", async (error, failure) => {
    const req = request({ applicationId: "d-1" });
    vi.mocked(getDraft).mockResolvedValue({ ok: true, data: draft({ revision: 2 }) });
    await openDraft(req, CONFIG);
    vi.mocked(saveDraft).mockResolvedValue({ ok: false, error: { ...error, message: "x" } });

    expect(await saveDraftPage(req, PAGE, CONFIG)).toEqual({ ok: false, failure });
  });

  it("should report unavailable rather than create a second draft when the draft was never read", async () => {
    const outcome = await saveDraftPage(request({ applicationId: "d-1" }), PAGE, CONFIG);

    expect(outcome).toEqual({ ok: false, failure: "unavailable" });
    expect(createDraft).not.toHaveBeenCalled();
  });

  it("should forget the draft id when the api no longer has the draft", async () => {
    const req = request({ applicationId: "d-1", paymentHandedOver: { applicationId: "d-1", at: 1 } });
    vi.mocked(getDraft).mockResolvedValue({ ok: true, data: draft() });
    await openDraft(req, CONFIG);
    vi.mocked(saveDraft).mockResolvedValue({ ok: false, error: { kind: "not-found", message: "x" } });

    const outcome = await saveDraftPage(req, PAGE, CONFIG);

    expect(outcome).toEqual({ ok: false, failure: "gone" });
    expect(getJourney(req.session).applicationId).toBeUndefined();
    expect(getJourney(req.session).paymentHandedOver).toBeUndefined();
  });

  it("should report the session over when there is no access token", async () => {
    const req = request({});
    delete (req.session as unknown as Record<string, unknown>).citizenSignIn;

    expect(await saveDraftPage(req, PAGE, CONFIG)).toEqual({ ok: false, failure: "session-over" });
  });

  it.each([
    [{ kind: "conflict", code: "STALE_REVISION" }, "stale"],
    [{ kind: "conflict" }, "unavailable"],
    [{ kind: "conflict", code: "TOO_MANY_DRAFTS" }, "too-many"],
    [{ kind: "too-large" }, "too-large"],
    [{ kind: "unauthorized" }, "session-over"],
    [{ kind: "unavailable" }, "unavailable"]
  ] as const)("should map %j to %s", async (error, failure) => {
    vi.mocked(createDraft).mockResolvedValue({ ok: false, error: { ...error, message: "x" } });

    expect(await saveDraftPage(request({}), PAGE, CONFIG)).toEqual({ ok: false, failure });
  });

  it("should answer unavailable when the api refuses a validated page, which logApiFailure logs", async () => {
    vi.mocked(createDraft).mockResolvedValue({
      ok: false,
      error: { kind: "validation", status: 400, message: "secret answer", fieldErrors: [{ field: "a", message: "secret answer" }] }
    });

    const outcome = await saveDraftPage(request({}), PAGE, CONFIG);

    expect(outcome).toEqual({ ok: false, failure: "unavailable" });
  });
});

describe("draftContentNotKept", () => {
  it("should strip the draft's content from the session as the response ends", () => {
    const req = request({ applicationId: "d-1" });
    const state = getJourney(req.session);
    state.answers = { ajnewname_text_1: "Ada" };
    state.visited = ["/ajnewname"];
    state.citizenship = { section: "1", provenance: "derived" };
    const end = vi.fn();
    const res = { end } as unknown as Response;

    draftContentNotKept()(req, res, vi.fn());
    res.end();

    expect(getJourney(req.session)).toMatchObject({ applicationId: "d-1", answers: {}, visited: [] });
    expect(getJourney(req.session).citizenship).toBeUndefined();
    expect(end).toHaveBeenCalled();
  });

  it("should not create a journey, and so not modify the session, for a request that never had one", () => {
    const req = { session: {} } as unknown as Request;
    const res = { end: vi.fn() } as unknown as Response;

    draftContentNotKept()(req, res, vi.fn());
    res.end();

    expect(req.session).toEqual({});
  });

  it("should leave a filed application's journey as it was", () => {
    const req = request({ applicationId: "d-1", reference: "KBDP2026-000123" });
    getJourney(req.session).answers = { ajnewname_text_1: "Ada" };
    const res = { end: vi.fn() } as unknown as Response;

    draftContentNotKept()(req, res, vi.fn());
    res.end();

    expect(getJourney(req.session).answers).toEqual({ ajnewname_text_1: "Ada" });
  });
});

function request(journey: { applicationId?: string; reference?: string; paymentHandedOver?: { applicationId: string; at: number } }): Request {
  const session = { deedPollJourney: { ...emptyJourney(), ...journey }, citizenSignIn: { citizen: { uid: "u", accessToken: TOKEN } } };
  return { session } as unknown as Request;
}

function draft(overrides: Partial<Parameters<typeof Object.assign>[1]> = {}) {
  return {
    id: "d-1",
    answers: {},
    progress: [],
    citizenship: null,
    revision: 1,
    createdAt: "2026-12-01T09:00:00Z",
    updatedAt: "2026-12-01T09:00:00Z",
    expiresAt: "2026-12-31T09:00:00Z",
    ...overrides
  };
}
