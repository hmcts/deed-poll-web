/**
 * The adapter against the mock, over real HTTP.
 *
 * Not against `vi.fn()` stubs of `fetch`: the things worth testing here are the seams a stub would
 * define away — a multipart body a server can actually parse, a timeout that really fires, a
 * connection that is really refused, and a 2xx whose body does not match the contract.
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { type RunningMockApi, startMockApi } from "../mock/server.js";
import {
  type ApiConfig,
  type ApiFailure,
  createDraft,
  deleteDraft,
  getDraft,
  listApplications,
  paymentStatus,
  saveDraft,
  startPayment,
  submitApplication,
  uploadDocument
} from "./client.js";

const DRAFT = {
  answers: { ajnewname_text_1: "Ada Lovelace", applicantsaddress: { address_line_1: "1 Test Street", postcode: "SW1A 1AA" } },
  citizenship: { section: "British Nationality Act 1981 s.1(1)", provenance: "derived" as const }
};

const CITIZEN = "mock-citizen-ada";

/** The one operation that carries no citizen bearer, for the tests about the service's own credential. */
const FILE = { name: "deed.pdf", mimeType: "application/pdf", bytes: new Uint8Array([1, 2, 3]) };

let mock: RunningMockApi;
let config: ApiConfig;

beforeAll(async () => {
  mock = await startMockApi();
  config = { baseUrl: mock.url, timeoutMs: 2000 };
});

afterAll(async () => {
  await mock.close();
});

beforeEach(async () => {
  mock.setScenario("happy-path");
  // Ten drafts per citizen is a real rule of the contract, so tests must not accumulate them.
  await fetch(`${mock.url}/__mock/reset`, { method: "POST" });
});

describe("the draft operations", () => {
  it.each(["/", "///", "/".repeat(20000)])("should tolerate trailing base URL slashes (%#)", async (suffix) => {
    const result = await createDraft(DRAFT, CITIZEN, { ...config, baseUrl: `${config.baseUrl}${suffix}` });
    expect(result.ok).toBe(true);
  });

  it("should return a draft with camelCase properties when the API accepts it", async () => {
    const result = await createDraft({ ...DRAFT, progress: ["ajnewname"] }, CITIZEN, config);

    expect(result).toEqual({
      ok: true,
      data: {
        id: expect.stringMatching(/./),
        answers: DRAFT.answers,
        progress: ["ajnewname"],
        citizenship: DRAFT.citizenship,
        revision: 1,
        createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
        updatedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
        expiresAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/)
      }
    });
  });

  it("should read back, list and delete a draft", async () => {
    const created = await createDraft(DRAFT, CITIZEN, config);
    if (!created.ok) throw new Error("draft was not created");

    const read = await getDraft(created.data.id, CITIZEN, config);
    const listed = await listApplications(CITIZEN, config);
    const deleted = await deleteDraft(created.data.id, CITIZEN, config);
    const gone = await getDraft(created.data.id, CITIZEN, config);

    expect(read).toEqual({ ok: true, data: created.data });
    expect(listed.ok && listed.data.map((draft) => draft.id)).toContain(created.data.id);
    expect(deleted).toEqual({ ok: true, data: undefined });
    expect(gone.ok).toBe(false);
    if (!gone.ok) expect(gone.error).toMatchObject({ kind: "not-found", status: 404 });
  });

  it("should treat a 200 with no body on delete as success", async () => {
    const server = createServer((_req, res) => res.writeHead(200).end());
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;

    const deleted = await deleteDraft("d-1", CITIZEN, { baseUrl: `http://127.0.0.1:${port}` });

    server.close();
    expect(deleted).toEqual({ ok: true, data: undefined });
  });

  it("should save a page by merging, and move the revision on", async () => {
    const created = await createDraft(DRAFT, CITIZEN, config);
    if (!created.ok) throw new Error("draft was not created");

    const saved = await saveDraft(created.data.id, { revision: 1, answers: { ajnewname_text_1: null, other_1: "x" }, citizenship: null }, CITIZEN, config);

    expect(saved.ok && saved.data.answers).toEqual({ applicantsaddress: DRAFT.answers.applicantsaddress, other_1: "x" });
    expect(saved.ok && saved.data.revision).toBe(2);
    expect(saved.ok && saved.data.citizenship).toBeNull();
  });

  it("should report a stale save as a conflict carrying its code", async () => {
    const created = await createDraft(DRAFT, CITIZEN, config);
    if (!created.ok) throw new Error("draft was not created");

    const result = await saveDraft(created.data.id, { revision: 99, answers: {} }, CITIZEN, config);

    expect(result).toMatchObject({ ok: false, error: { kind: "conflict", status: 409, code: "STALE_REVISION" } });
  });

  it("should report field errors from a 400", async () => {
    const result = await createDraft({ answers: { "Bad Name": "x" } }, CITIZEN, config);

    expect(result).toMatchObject({ ok: false, error: { kind: "validation", status: 400, fieldErrors: [{ field: "Bad Name" }] } });
  });

  it("should report too-large for a 413", async () => {
    const result = await createDraft({ answers: { a_1: "x".repeat(65 * 1024) } }, CITIZEN, config);

    expect(result).toMatchObject({ ok: false, error: { kind: "too-large", status: 413 } });
  });

  it("should report TOO_MANY_DRAFTS from the eleventh draft", async () => {
    await fetch(`${mock.url}/__mock/reset`, { method: "POST" });
    for (let i = 0; i < 10; i++) await createDraft({}, CITIZEN, config);

    const result = await createDraft({}, CITIZEN, config);

    expect(result).toMatchObject({ ok: false, error: { kind: "conflict", code: "TOO_MANY_DRAFTS" } });
  });

  it("should report unauthorized, not auth, when the citizen's bearer is refused", async () => {
    mock.setScenario("session-over");

    const result = await listApplications(CITIZEN, config);

    expect(result).toMatchObject({ ok: false, error: { kind: "unauthorized", status: 401 } });
  });

  it("should report auth for a 403 and unavailable for a 429 or a 500", async () => {
    mock.setScenario("api-forbidden");
    const forbidden = await listApplications(CITIZEN, config);
    mock.setScenario("api-throttled");
    const throttled = await listApplications(CITIZEN, config);
    mock.setScenario("api-error");
    const broken = await listApplications(CITIZEN, config);

    expect(forbidden).toMatchObject({ ok: false, error: { kind: "auth", status: 403 } });
    expect(throttled).toMatchObject({ ok: false, error: { kind: "unavailable", status: 429 } });
    expect(broken).toMatchObject({ ok: false, error: { kind: "unavailable", status: 500 } });
  });
});

describe("listApplications", () => {
  it("should list drafts only without include, in the dashboard's camelCase shape", async () => {
    const id = await draftId();

    const listed = await listApplications(CITIZEN, config);

    expect(listed).toEqual({
      ok: true,
      data: [
        {
          id,
          kind: null,
          title: "Ada Lovelace",
          status: "IN_PROGRESS",
          action: "CONTINUE",
          startedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
          updatedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
          expiresAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
          submittedAt: null,
          reference: null,
          isDeletable: true,
          isPaid: false,
          nextStep: null
        }
      ]
    });
  });

  it("should add submitted applications with include submitted, each with the api's status", async () => {
    const id = await submittedId();

    const draftsOnly = await listApplications(CITIZEN, config);
    const everything = await listApplications(CITIZEN, config, { include: "submitted" });

    expect(draftsOnly).toEqual({ ok: true, data: [] });
    expect(everything).toMatchObject({
      ok: true,
      data: [
        {
          id,
          status: "RECEIVED",
          action: "NONE",
          updatedAt: null,
          expiresAt: null,
          submittedAt: expect.stringMatching(/^\d{4}-/),
          reference: expect.stringMatching(/^KBDP\d{4}-\d+$/),
          isDeletable: false,
          isPaid: false
        }
      ]
    });
  });

  it("should send include as a query parameter", async () => {
    const seen: string[] = [];
    const stub = await stubServer((url) => {
      seen.push(url);
      return [];
    });

    await listApplications(CITIZEN, { baseUrl: stub.url }, { include: "submitted" });

    await stub.close();
    expect(seen).toEqual(["/citizen/applications?include=submitted"]);
  });

  it("should read a status it does not know as no status, rather than refusing the list", async () => {
    const stub = await stubServer(() => [{ id: "a-1", status: "ON_THE_MOON", action: "NONE", deletable: false, paid: false }]);

    const listed = await listApplications(CITIZEN, { baseUrl: stub.url });

    await stub.close();
    expect(listed).toMatchObject({ ok: true, data: [{ id: "a-1", status: null }] });
  });

  it("should read an omitted nullable property as null, as the api's spec does not require them", async () => {
    const stub = await stubServer(() => [{ id: "a-1", status: "IN_PROGRESS", action: "CONTINUE", deletable: true, paid: false }]);

    const listed = await listApplications(CITIZEN, { baseUrl: stub.url });

    await stub.close();
    expect(listed).toEqual({
      ok: true,
      data: [
        {
          id: "a-1",
          kind: null,
          title: null,
          status: "IN_PROGRESS",
          action: "CONTINUE",
          startedAt: null,
          updatedAt: null,
          expiresAt: null,
          submittedAt: null,
          reference: null,
          isDeletable: true,
          isPaid: false,
          nextStep: null
        }
      ]
    });
  });

  it("should read the api's next step as it is, a usual figure, longer than usual and none", async () => {
    const submitted = { action: "NONE", deletable: false, paid: false };
    const stub = await stubServer(() => [
      { ...submitted, id: "usual", status: "RECEIVED", next_step: { usual_days: 14, longer_than_usual: false } },
      { ...submitted, id: "longer", status: "BEING_CONSIDERED", next_step: { usual_days: 28, longer_than_usual: true } },
      { ...submitted, id: "none", status: "ENROLLED", next_step: null },
      { ...submitted, id: "older-api", status: "RETURNED" }
    ]);

    const listed = await listApplications(CITIZEN, { baseUrl: stub.url });

    await stub.close();
    expect(listed).toMatchObject({
      ok: true,
      data: [
        { id: "usual", nextStep: { usualDays: 14, isLongerThanUsual: false } },
        { id: "longer", nextStep: { usualDays: 28, isLongerThanUsual: true } },
        { id: "none", nextStep: null },
        { id: "older-api", nextStep: null }
      ]
    });
  });

  it("should report invalid-response when the next step has no usual figure of at least one day", async () => {
    const stub = await stubServer(() => [
      { id: "a-1", status: "RECEIVED", action: "NONE", deletable: false, paid: false, next_step: { usual_days: 0, longer_than_usual: false } }
    ]);

    const listed = await listApplications(CITIZEN, { baseUrl: stub.url });

    await stub.close();
    expect(listed).toMatchObject({ ok: false, error: { kind: "invalid-response", message: expect.stringContaining("usual_days") } });
  });

  it.each([
    ["a fractional usual figure", { usual_days: 14.5, longer_than_usual: false }],
    ["no longer-than-usual flag", { usual_days: 14 }],
    ["an empty object", {}]
  ])("should report invalid-response when the next step has %s", async (_, nextStep) => {
    const stub = await stubServer(() => [{ id: "a-1", status: "RECEIVED", action: "NONE", deletable: false, paid: false, next_step: nextStep }]);

    const listed = await listApplications(CITIZEN, { baseUrl: stub.url });

    await stub.close();
    expect(listed).toMatchObject({ ok: false, error: { kind: "invalid-response" } });
  });

  it("should report invalid-response when a required property is missing", async () => {
    const stub = await stubServer(() => [{ id: "a-1", status: "IN_PROGRESS", action: "CONTINUE", paid: false }]);

    const listed = await listApplications(CITIZEN, { baseUrl: stub.url });

    await stub.close();
    expect(listed).toMatchObject({ ok: false, error: { kind: "invalid-response", message: expect.stringContaining("deletable") } });
  });
});

describe("deleteDraft", () => {
  it("should report a draft that holds a payment as a HOLDS_PAYMENT conflict, and delete nothing", async () => {
    const id = await paidId();

    const deleted = await deleteDraft(id, CITIZEN, config);
    const read = await getDraft(id, CITIZEN, config);

    expect(deleted).toMatchObject({ ok: false, error: { kind: "conflict", status: 409, code: "HOLDS_PAYMENT" } });
    expect(read.ok).toBe(true);
  });
});

describe("startPayment", () => {
  it("should return somewhere to send the browser, carrying no amount or state in the URL", async () => {
    const id = await draftId();

    const result = await startPayment(id, CITIZEN, config);

    expect(result).toMatchObject({ ok: true, data: { state: "created", amountPence: expect.any(Number) } });
    if (!result.ok) return;
    expect(result.data.nextUrl).toMatch(/^http:\/\/localhost:\d+\/__mock\/pay\//);
    expect(result.data.nextUrl).not.toMatch(/amount|status|state|paid/);
  });

  it("should resume the payment in progress rather than start a second", async () => {
    mock.setScenario("payment-pending");
    const id = await draftId();
    const first = await startPayment(id, CITIZEN, config);

    const again = await startPayment(id, CITIZEN, config);

    expect(first.ok).toBe(true);
    expect(again.ok).toBe(true);
    if (!first.ok || !again.ok) return;
    expect(first.data.nextUrl).toEqual(expect.any(String));
    expect(again.data).toEqual({ ...first.data, state: "started" });
  });

  it("should answer success with no nextUrl once paid", async () => {
    const id = await paidId();

    const result = await startPayment(id, CITIZEN, config);

    expect(result).toMatchObject({ ok: true, data: { state: "success", nextUrl: null } });
  });

  it("should report not-found for another citizen's draft", async () => {
    const id = await draftId();

    const result = await startPayment(id, "mock-citizen-grace", config);

    expect(result).toMatchObject({ ok: false, error: { kind: "not-found", status: 404 } });
  });

  it("should report the api's field errors when it refuses to start a payment for a draft that would not become a case", async () => {
    // A raw server, because the mock does not refuse a payment start: the 400 is the api's own check.
    const refusing = await listen(
      createServer((_req, res) => {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ errors: [{ field: "legalrepresentative_email_1", message: "Enter an email address" }] }));
      })
    );

    try {
      const result = await startPayment("abc", CITIZEN, { baseUrl: refusing.url, timeoutMs: 2000 });

      expect(result).toMatchObject({
        ok: false,
        error: { kind: "validation", status: 400, fieldErrors: [{ field: "legalrepresentative_email_1", message: "Enter an email address" }] }
      });
    } finally {
      await refusing.close();
    }
  });
});

describe("paymentStatus", () => {
  it("should report not_started, not not-found, for a draft with no payment", async () => {
    const id = await draftId();

    const result = await paymentStatus(id, CITIZEN, config);

    expect(result).toEqual({ ok: true, data: { state: "not_started", nextUrl: null, amountPence: null } });
  });

  it("should report started before success when the payment is not resolved on return", async () => {
    mock.setScenario("payment-success");
    const id = await draftId();
    await startPayment(id, CITIZEN, config);

    const first = await paymentStatus(id, CITIZEN, config);
    const second = await paymentStatus(id, CITIZEN, config);
    const third = await paymentStatus(id, CITIZEN, config);

    expect(first).toMatchObject({ ok: true, data: { state: "started", nextUrl: expect.any(String) } });
    expect(second.ok && second.data.state).toBe("started");
    expect(third).toMatchObject({ ok: true, data: { state: "success", nextUrl: null } });
  });

  it("should report failed when the payment fails", async () => {
    mock.setScenario("payment-failure");
    const id = await draftId();
    await startPayment(id, CITIZEN, config);

    const result = await paymentStatus(id, CITIZEN, config);

    expect(result).toMatchObject({ ok: true, data: { state: "failed", nextUrl: null } });
  });

  it("should report not-found once the draft is submitted", async () => {
    const id = await submittedId();

    const result = await paymentStatus(id, CITIZEN, config);

    expect(result).toMatchObject({ ok: false, error: { kind: "not-found" } });
  });
});

describe("submitApplication", () => {
  it("should return a KBDP reference in the format the service prints on correspondence", async () => {
    const id = await paidId();

    const result = await submitApplication(id, CITIZEN, config);

    expect(result).toEqual({ ok: true, data: { reference: expect.stringMatching(/^KBDP\d{4}-\d+$/) } });
  });

  it("should answer the same reference on a replay rather than allocating a second", async () => {
    const id = await paidId();
    const first = await submitApplication(id, CITIZEN, config);

    const replay = await submitApplication(id, CITIZEN, config);

    expect(first.ok).toBe(true);
    expect(replay).toEqual(first);
  });

  it("should report payment-required, not unknown, for a 402", async () => {
    const id = await draftId();

    const result = await submitApplication(id, CITIZEN, config);

    expect(result).toEqual({ ok: false, error: { kind: "payment-required", status: 402, message: "We could not find a payment for this application." } });
  });

  it("should report the API's field errors when the fixture rejects the submission", async () => {
    const id = await paidId();
    mock.setScenario("validation-rejection");

    const result = await submitApplication(id, CITIZEN, config);

    expect(result).toMatchObject({
      ok: false,
      error: { kind: "validation", status: 400, fieldErrors: [{ field: "ajnewname_text_1", message: "Enter the name you want to change to" }] }
    });
  });

  it.each(["STALE_REVISION", "PAYMENT_ALREADY_USED"] as const)("should report a 409 %s as a conflict carrying its code", async (code) => {
    const conflicted = await listen(
      createServer((_req, res) => {
        res.writeHead(409, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "Conflict", code }));
      })
    );

    try {
      const result = await submitApplication("abc", CITIZEN, { baseUrl: conflicted.url, timeoutMs: 2000 });

      expect(result).toEqual({ ok: false, error: { kind: "conflict", status: 409, message: "Conflict", code } });
    } finally {
      await conflicted.close();
    }
  });
});

describe("uploadDocument", () => {
  it("should forward the file's name, type and exact byte count", async () => {
    const id = await draftId();
    const bytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0d, 0x0a, 0x00, 0xff]);

    const result = await uploadDocument(id, { name: "birth-certificate.pdf", mimeType: "application/pdf", bytes }, config);

    expect(result).toEqual({
      ok: true,
      data: { id: expect.stringMatching(/./), name: "birth-certificate.pdf", mimeType: "application/pdf", size: bytes.length }
    });
  });
});

describe("when the API is unavailable", () => {
  it("should report unavailable for a 503, not a validation failure", async () => {
    mock.setScenario("api-unavailable");

    const result = await createDraft(DRAFT, CITIZEN, config);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe("unavailable");
    expect(result.error.status).toBe(503);
  });

  it("should report unavailable when the connection is refused", async () => {
    // Port 1 is privileged and nothing is listening: a refused connection rather than a status code.
    const result = await paymentStatus("any-id", CITIZEN, { baseUrl: "http://localhost:1", timeoutMs: 2000 });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe("unavailable");
    expect(result.error.status).toBeUndefined();
  });

  it("should report a timeout, distinctly from unavailable, when the API never answers", async () => {
    const silent = await listen(createServer(() => {}));

    try {
      const result = await paymentStatus("any-id", CITIZEN, { baseUrl: silent.url, timeoutMs: 50 });

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.kind).toBe("timeout");
    } finally {
      await silent.close();
    }
  });
});

describe("when the API answers 2xx with a body that breaks the contract", () => {
  it("should report invalid-response rather than passing the body on", async () => {
    // The failure this prevents: `reference` absent from a 201, reaching a confirmation panel as the
    // string "undefined". The spec requires nothing of the schema, but a success without one fails at the call.
    const liar = await listen(
      createServer((_req, res) => {
        res.writeHead(201, { "content-type": "application/json" });
        res.end(JSON.stringify({}));
      })
    );

    try {
      const result = await submitApplication("abc", CITIZEN, { baseUrl: liar.url, timeoutMs: 2000 });

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.kind).toBe("invalid-response");
      expect(result.error.message).toContain("reference");
    } finally {
      await liar.close();
    }
  });

  it("should report invalid-response for a reference in the wrong format", async () => {
    const wrongFormat = await listen(
      createServer((_req, res) => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ reference: "DP-2026-1" }));
      })
    );

    try {
      const result = await submitApplication("abc", CITIZEN, { baseUrl: wrongFormat.url, timeoutMs: 2000 });

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.kind).toBe("invalid-response");
    } finally {
      await wrongFormat.close();
    }
  });

  it("should report invalid-response for a payment state the contract does not name", async () => {
    const unknownState = await listen(
      createServer((_req, res) => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ state: "refunded" }));
      })
    );

    try {
      const result = await paymentStatus("abc", CITIZEN, { baseUrl: unknownState.url, timeoutMs: 2000 });

      expect(result).toMatchObject({ ok: false, error: { kind: "invalid-response" } });
    } finally {
      await unknownState.close();
    }
  });

  it("should report invalid-response for a body that is not JSON", async () => {
    const html = await listen(
      createServer((_req, res) => {
        res.writeHead(200, { "content-type": "text/html" });
        res.end("<html><body>Gateway</body></html>");
      })
    );

    try {
      const result = await paymentStatus("abc", CITIZEN, { baseUrl: html.url, timeoutMs: 2000 });

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.kind).toBe("invalid-response");
    } finally {
      await html.close();
    }
  });
});

describe("the ServiceAuthorization header", () => {
  // Shaped like an S2S token so nothing accidentally passes by being short or unsplittable.
  const TOKEN = "header.eyJzdWIiOiJkZWVkX3BvbGxfd2ViIn0.signature";

  it("should be sent on every operation the contract secures, including the multipart upload", async () => {
    const seen: (string | undefined)[] = [];
    const recorder = await listen(recording(seen));

    try {
      const secured: ApiConfig = { baseUrl: recorder.url, timeoutMs: 2000, getServiceToken: async () => ({ ok: true, token: TOKEN }) };

      await createDraft(DRAFT, CITIZEN, secured);
      await startPayment("a-1", CITIZEN, secured);
      await paymentStatus("a-1", CITIZEN, secured);
      await submitApplication("a-1", CITIZEN, secured);
      await uploadDocument("a-1", FILE, secured);

      expect(seen).toHaveLength(5);
      // Unprefixed. openapi.yaml declares an apiKey header, every other CFT caller sends the bare
      // token, and a helpfully-added `Bearer ` would earn a 401 on all of them.
      expect(seen).toEqual(Array(5).fill(TOKEN));
    } finally {
      await recorder.close();
    }
  });

  it("should be absent when no provider is configured, so the in-memory mock still works", async () => {
    const seen: (string | undefined)[] = [];
    const recorder = await listen(recording(seen));

    try {
      await uploadDocument("a-1", FILE, { baseUrl: recorder.url, timeoutMs: 2000 });

      expect(seen).toEqual([undefined]);
    } finally {
      await recorder.close();
    }
  });

  it("should not attempt the call at all when no token can be leased", async () => {
    const seen: (string | undefined)[] = [];
    const recorder = await listen(recording(seen));
    const failure = { kind: "auth" as const, message: "service-auth-provider-api refused a lease for deed_poll_web (403)" };

    try {
      const result = await uploadDocument("a-1", FILE, {
        baseUrl: recorder.url,
        timeoutMs: 2000,
        getServiceToken: async () => ({ ok: false, error: failure })
      });

      // Sending it unauthenticated instead would earn a 401 that reads as the API rejecting the
      // applicant, and lose the fact that this service never had a token.
      expect(seen).toEqual([]);
      expect(result).toEqual({ ok: false, error: failure });
    } finally {
      await recorder.close();
    }
  });

  it("should report auth, not unavailable, when the API rejects the token", async () => {
    for (const status of [401, 403]) {
      const rejecting = await listen(
        createServer((_req, res) => {
          res.writeHead(status, { "content-type": "application/json" });
          res.end(JSON.stringify({ message: "ServiceAuthorization is not valid" }));
        })
      );

      try {
        const result = await uploadDocument("a-1", FILE, {
          baseUrl: rejecting.url,
          timeoutMs: 2000,
          getServiceToken: async () => ({ ok: true, token: TOKEN })
        });

        expect(result.ok).toBe(false);
        if (result.ok) return;
        // The call presents no citizen credential, so neither status can be about a citizen.
        expect(result.error.kind).toBe("auth");
        expect(result.error.status).toBe(status);
      } finally {
        await rejecting.close();
      }
    }
  });

  it.each([401, 403])("should report auth with a generic message when a %i carries no body", async (status) => {
    // What the API actually sends: its S2S filter sets the status and writes nothing, which is why
    // openapi.yaml's `Forbidden` declares no content.
    const refusing = await listen(
      createServer((_req, res) => {
        res.writeHead(status);
        res.end();
      })
    );

    try {
      const result = await uploadDocument("a-1", FILE, { baseUrl: refusing.url, timeoutMs: 2000, getServiceToken: async () => ({ ok: true, token: TOKEN }) });

      expect(result).toEqual({ ok: false, error: { kind: "auth", status, message: `deed-poll-api answered ${status}` } });
    } finally {
      await refusing.close();
    }
  });

  it("should never carry token material into an error result", async () => {
    const rejecting = await listen(
      createServer((_req, res) => {
        res.writeHead(401, { "content-type": "application/json" });
        res.end(JSON.stringify({ message: "ServiceAuthorization is not valid" }));
      })
    );

    try {
      const result = await uploadDocument("a-1", FILE, { baseUrl: rejecting.url, timeoutMs: 2000, getServiceToken: async () => ({ ok: true, token: TOKEN }) });

      // An error is logged and a log is retained. The token must not travel with it.
      expect(JSON.stringify(result)).not.toContain(TOKEN);
    } finally {
      await rejecting.close();
    }
  });
});

describe("the citizen's bearer", () => {
  it("should be sent on every citizen operation and not on the upload", async () => {
    const seen: (string | undefined)[] = [];
    const recorder = await listen(
      createServer((req, res) => {
        seen.push(req.headers.authorization);
        res.writeHead(500, { "content-type": "application/json" });
        res.end("{}");
      })
    );

    try {
      const unauthenticated: ApiConfig = { baseUrl: recorder.url, timeoutMs: 2000 };

      await getDraft("d-1", "citizen-token", unauthenticated);
      await startPayment("d-1", "citizen-token", unauthenticated);
      await paymentStatus("d-1", "citizen-token", unauthenticated);
      await submitApplication("d-1", "citizen-token", unauthenticated);
      await uploadDocument("a-1", FILE, unauthenticated);

      expect(seen).toEqual([...Array(4).fill("Bearer citizen-token"), undefined]);
    } finally {
      await recorder.close();
    }
  });

  it("should not carry the token into an error result", async () => {
    const result = await getDraft("d-1", "citizen-token", { baseUrl: "http://localhost:1", timeoutMs: 500 });

    expect(JSON.stringify(result)).not.toContain("citizen-token");
  });
});

/** Records the `ServiceAuthorization` of each request, consuming the body so multipart completes. */
function recording(seen: (string | undefined)[]): Server {
  return createServer((req, res) => {
    req.on("data", () => {});
    req.on("end", () => {
      seen.push(req.headers.serviceauthorization as string | undefined);
      res.writeHead(500, { "content-type": "application/json" });
      res.end("{}");
    });
  });
}

async function draftId(): Promise<string> {
  const created = await createDraft(DRAFT, CITIZEN, config);
  if (!created.ok) throw new Error(`draft was not created: ${created.error.message}`);

  return created.data.id;
}

/** A draft whose payment the happy path has reported `success`. */
async function paidId(): Promise<string> {
  const id = await draftId();
  const payment = await startPayment(id, CITIZEN, config);
  if (!payment.ok) throw new Error(`payment was not started: ${payment.error.message}`);
  await paymentStatus(id, CITIZEN, config);

  return id;
}

async function submittedId(): Promise<string> {
  const id = await paidId();
  const submitted = await submitApplication(id, CITIZEN, config);
  if (!submitted.ok) throw new Error(`application was not submitted: ${submitted.error.message}`);

  return id;
}

describe("ApiConfig.onFailure", () => {
  it("should be told of a draft that breaks the contract, with the method, the path and the error", async () => {
    // The 2026-12-11 failure: a create answered without `updated_at`, which the page shows as "unavailable".
    const { updated_at: _omitted, ...withoutUpdatedAt } = {
      id: "3f2b8c1e-9a4d-4e7b-8c2a-1d5e6f7a8b9c",
      answers: {},
      progress: [],
      citizenship: null,
      revision: 1,
      created_at: "2026-12-11T14:45:04Z",
      updated_at: "2026-12-11T14:45:04Z",
      expires_at: "2027-01-10T14:45:04Z"
    };
    const api = await listen(
      createServer((_req, res) => {
        res.writeHead(201, { "content-type": "application/json" });
        res.end(JSON.stringify(withoutUpdatedAt));
      })
    );
    const failures: ApiFailure[] = [];

    try {
      const result = await createDraft(DRAFT, CITIZEN, { baseUrl: api.url, timeoutMs: 2000, onFailure: (f) => failures.push(f) });

      expect(result.ok).toBe(false);
      expect(failures).toHaveLength(1);
      expect(failures[0]?.method).toBe("POST");
      expect(failures[0]?.path).toBe("/citizen/applications");
      expect(failures[0]?.error.kind).toBe("invalid-response");
      expect(failures[0]?.error.message).toContain("updated_at");
    } finally {
      await api.close();
    }
  });

  it("should be told of a connection that could not be made", async () => {
    const failures: ApiFailure[] = [];

    await listApplications(CITIZEN, { baseUrl: "http://127.0.0.1:1", timeoutMs: 2000, onFailure: (f) => failures.push(f) });

    expect(failures.map((f) => f.error.kind)).toEqual(["unavailable"]);
  });

  it("should not be called when the call succeeds", async () => {
    const failures: ApiFailure[] = [];

    const result = await createDraft(DRAFT, CITIZEN, { ...config, onFailure: (f) => failures.push(f) });

    expect(result.ok).toBe(true);
    expect(failures).toEqual([]);
  });

  it("should not turn a failed call into an exception when the hook itself throws", async () => {
    const result = await listApplications(CITIZEN, {
      baseUrl: "http://127.0.0.1:1",
      timeoutMs: 2000,
      onFailure: () => {
        throw new Error("a broken logger");
      }
    });

    expect(result.ok).toBe(false);
  });
});

/** A bare server answering every request 200 with `answer(url)` as JSON, for list shapes the mock never sends. */
function stubServer(answer: (url: string) => unknown): Promise<{ url: string; close: () => Promise<void> }> {
  return listen(
    createServer((req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(answer(req.url ?? "")));
    })
  );
}

/** Bind a bare server on a free port, for the failures the mock is too well-behaved to produce. */
async function listen(server: Server): Promise<{ url: string; close: () => Promise<void> }> {
  await new Promise<void>((resolve) => server.listen(0, () => resolve()));
  const address = server.address();
  const port = address && typeof address === "object" ? address.port : 0;

  return {
    url: `http://localhost:${port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        // A hung request holds the socket open, so close what is still connected too.
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      })
  };
}
