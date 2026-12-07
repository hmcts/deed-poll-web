/**
 * The mock's own routes — the ones outside the contract, which the adapter therefore never exercises.
 *
 * These matter because the e2e suite drives them out of process: if `POST /__mock/scenario` silently
 * did nothing, the payment-failure spec would walk the happy path and pass while proving nothing.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { type RunningMockApi, startMockApi } from "./server.js";

const AS_ADA = { authorization: "Bearer mock-citizen-ada" };
const AS_GRACE = { authorization: "Bearer mock-citizen-grace" };

let mock: RunningMockApi;

beforeAll(async () => {
  mock = await startMockApi();
});

afterAll(async () => {
  await mock.close();
});

beforeEach(async () => {
  mock.setScenario("happy-path");
  await fetch(`${mock.url}/__mock/reset`, { method: "POST" });
});

describe("GET /health", () => {
  it("should report UP so dev tooling has something to wait for", async () => {
    const response = await fetch(`${mock.url}/health`);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ status: "UP" });
  });
});

describe("POST /__mock/scenario", () => {
  it("should switch behaviour without restarting, so one e2e run can walk both payment paths", async () => {
    const response = await fetch(`${mock.url}/__mock/scenario`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ scenario: "payment-failure" })
    });

    expect(response.status).toBe(200);
    expect(mock.scenario).toBe("payment-failure");
  });

  it("should reject an unknown scenario rather than falling back to the default", async () => {
    const response = await fetch(`${mock.url}/__mock/scenario`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ scenario: "payment-explodes" })
    });

    expect(response.status).toBe(400);
    expect(mock.scenario).toBe("happy-path");
  });

  it("should reject an Object.prototype key rather than accepting it as a scenario", async () => {
    // A guard written with `in` accepts "toString": the lookup then yields `undefined`, whose falsy
    // `reachable` makes every contract endpoint answer 503 for the rest of the process.
    const response = await fetch(`${mock.url}/__mock/scenario`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ scenario: "toString" })
    });

    expect(response.status).toBe(400);
    expect(mock.scenario).toBe("happy-path");
  });

  it("should stay reachable while the api-unavailable scenario is in force, so a test can switch back", async () => {
    mock.setScenario("api-unavailable");

    const contractRoute = await fetch(`${mock.url}/citizen/applications`, { headers: AS_ADA });
    const controlRoute = await fetch(`${mock.url}/__mock/scenario`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ scenario: "happy-path" })
    });

    expect(contractRoute.status).toBe(503);
    expect(controlRoute.status).toBe(200);
    expect(mock.scenario).toBe("happy-path");
  });
});

describe("POST /__mock/reset", () => {
  it("should forget applications so one test's submission cannot be read by the next", async () => {
    const id = await draftId();

    await fetch(`${mock.url}/__mock/reset`, { method: "POST" });

    const response = await fetch(`${mock.url}/applications/${id}`);
    expect(response.status).toBe(404);
  });
});

describe("GET /__mock/pay/{reference}", () => {
  it("should stand in for the card page with no amount or status in the page's links", async () => {
    const id = await draftId();
    await fetch(`${mock.url}/applications/${id}/submit`, { method: "POST" });
    const payment = await fetch(`${mock.url}/applications/${id}/payment`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ return_url: "http://localhost:3000/payment-return" })
    });
    const { next_url } = (await payment.json()) as { next_url: string };

    const page = await fetch(next_url);
    const html = await page.text();

    expect(page.status).toBe(200);
    expect(html).toContain('href="http://localhost:3000/payment-return"');
    expect(html).not.toMatch(/amount|paid|status=/);
  });

  it("should answer 404 for a payment reference it never issued", async () => {
    const page = await fetch(`${mock.url}/__mock/pay/RC-MOCK-nonexistent`);

    expect(page.status).toBe(404);
  });
});

describe("POST /applications/{id}/payment", () => {
  it("should refuse a second payment once one has succeeded, so an applicant cannot be charged twice", async () => {
    const id = await draftId();
    await fetch(`${mock.url}/applications/${id}/submit`, { method: "POST" });
    const first = await startPayment(id);
    // The happy-path scenario reports success on the first poll, which is what makes the application paid.
    await fetch(`${mock.url}/applications/${id}/payment`);

    const second = await startPayment(id);

    expect(first.status).toBe(201);
    expect(second.status).toBe(409);
  });

  it("should refuse a payment for a draft that has not been submitted", async () => {
    const response = await startPayment(await draftId());

    expect(response.status).toBe(409);
  });

  it("should let a new attempt read the current scenario without rewriting the attempt that failed", async () => {
    mock.setScenario("payment-failure");
    const id = await draftId();
    await fetch(`${mock.url}/applications/${id}/submit`, { method: "POST" });
    await startPayment(id);
    const failed = await paymentStatusOf(id);

    // What the retry test does. The settled attempt keeps its answer — a failed payment does not become
    // successful because the scenario moved on — and only a NEW attempt reads the new one.
    mock.setScenario("happy-path");
    const afterSwitch = await paymentStatusOf(id);
    await startPayment(id);
    const afterRetry = await paymentStatusOf(id);

    expect(failed).toBe("failed");
    expect(afterSwitch).toBe("failed");
    expect(afterRetry).toBe("success");
  });
});

describe("references", () => {
  it("should allocate a distinct serial per application in the KBDP{year}-{serial} format", async () => {
    const first = await submitReference();
    const second = await submitReference();

    expect(first).toMatch(new RegExp(`^KBDP${new Date().getFullYear()}-\\d{6}$`));
    expect(second).not.toBe(first);
  });
});

async function draftId(): Promise<string> {
  const response = await fetch(`${mock.url}/citizen/applications`, {
    method: "POST",
    headers: { "content-type": "application/json", ...AS_ADA },
    body: JSON.stringify({ answers: { ajnewname_text_1: "Ada Lovelace" }, citizenship: null })
  });
  const { id } = (await response.json()) as { id: string };

  return id;
}

function startPayment(id: string): Promise<Response> {
  return fetch(`${mock.url}/applications/${id}/payment`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ return_url: "http://localhost:3000/payment-return" })
  });
}

async function paymentStatusOf(id: string): Promise<string> {
  const response = await fetch(`${mock.url}/applications/${id}/payment`);
  const { status } = (await response.json()) as { status: string };

  return status;
}

async function submitReference(): Promise<string> {
  const id = await draftId();
  const response = await fetch(`${mock.url}/applications/${id}/submit`, { method: "POST" });
  const { reference } = (await response.json()) as { reference: string };

  return reference;
}

describe("the citizen operations", () => {
  const JSON_HEADERS = { "content-type": "application/json" };

  function create(body: unknown, headers: Record<string, string> = AS_ADA): Promise<Response> {
    return fetch(`${mock.url}/citizen/applications`, { method: "POST", headers: { ...JSON_HEADERS, ...headers }, body: JSON.stringify(body) });
  }

  function save(id: string, body: unknown, headers: Record<string, string> = AS_ADA): Promise<Response> {
    return fetch(`${mock.url}/citizen/applications/${id}`, { method: "PATCH", headers: { ...JSON_HEADERS, ...headers }, body: JSON.stringify(body) });
  }

  async function created(body: unknown = { answers: { a_1: "one" }, progress: ["a"] }): Promise<{ id: string; revision: number }> {
    return (await (await create(body)).json()) as { id: string; revision: number };
  }

  it("should answer 401 without a bearer", async () => {
    const response = await fetch(`${mock.url}/citizen/applications`);

    expect(response.status).toBe(401);
  });

  it("should create at revision 1 with an expiry and list it for its owner only", async () => {
    const response = await create({ answers: { a_1: "one" }, progress: ["a"] });
    const draft = (await response.json()) as { id: string; revision: number; expires_at: string };
    const mine = (await (await fetch(`${mock.url}/citizen/applications`, { headers: AS_ADA })).json()) as { id: string }[];
    const theirs = (await (await fetch(`${mock.url}/citizen/applications`, { headers: AS_GRACE })).json()) as unknown[];

    expect(response.status).toBe(201);
    expect(draft.revision).toBe(1);
    expect(new Date(draft.expires_at).getTime()).toBeGreaterThan(Date.now());
    expect(mine.map((item) => item.id)).toEqual([draft.id]);
    expect(theirs).toEqual([]);
  });

  it("should answer another citizen's draft with the same 404 as an unknown one", async () => {
    const { id } = await created();

    const other = await fetch(`${mock.url}/citizen/applications/${id}`, { headers: AS_GRACE });
    const unknown = await fetch(`${mock.url}/citizen/applications/nope`, { headers: AS_ADA });

    expect(other.status).toBe(404);
    expect(unknown.status).toBe(404);
  });

  it("should merge answers on a save, remove a null one and move the revision on", async () => {
    const { id, revision } = await created({ answers: { a_1: "one", b_1: "two" } });

    const response = await save(id, { revision, answers: { a_1: null, c_1: ["x"] }, progress: ["a", "b"] });
    const draft = (await response.json()) as { answers: unknown; progress: string[]; revision: number };

    expect(response.status).toBe(200);
    expect(draft.answers).toEqual({ b_1: "two", c_1: ["x"] });
    expect(draft.progress).toEqual(["a", "b"]);
    expect(draft.revision).toBe(revision + 1);
  });

  it("should refuse a stale revision with 409 STALE_REVISION and save nothing", async () => {
    const { id, revision } = await created();
    await save(id, { revision, answers: { a_1: "newer" } });

    const response = await save(id, { revision, answers: { a_1: "older" } });
    const read = (await (await fetch(`${mock.url}/citizen/applications/${id}`, { headers: AS_ADA })).json()) as { answers: unknown };

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ code: "STALE_REVISION" });
    expect(read.answers).toEqual({ a_1: "newer" });
  });

  it("should refuse a bad field name, a NUL and a save with no revision with 400 and fieldErrors", async () => {
    const { id } = await created();

    const badName = await create({ answers: { "Bad-Name": "x" } });
    const nul = await create({ answers: { a_1: "a\u0000b" } });
    const noRevision = await save(id, { answers: {} });

    expect(badName.status).toBe(400);
    await expect(badName.json()).resolves.toMatchObject({ fieldErrors: { "Bad-Name": expect.any(String) } });
    expect(nul.status).toBe(400);
    expect(noRevision.status).toBe(400);
  });

  it("should answer 413 for answers over 64 KiB", async () => {
    const response = await create({ answers: { a_1: "x".repeat(65 * 1024) } });

    expect(response.status).toBe(413);
  });

  it("should answer 409 TOO_MANY_DRAFTS for an eleventh draft", async () => {
    for (let i = 0; i < 10; i++) await create({});

    const response = await create({});

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ code: "TOO_MANY_DRAFTS" });
  });

  it("should delete a draft and then answer 404", async () => {
    const { id } = await created();

    const deleted = await fetch(`${mock.url}/citizen/applications/${id}`, { method: "DELETE", headers: AS_ADA });
    const read = await fetch(`${mock.url}/citizen/applications/${id}`, { headers: AS_ADA });

    expect(deleted.status).toBe(204);
    expect(read.status).toBe(404);
  });

  it("should find a citizen's drafts again under a new token for the same subject", async () => {
    const jwt = (sub: string, n: number) => `Bearer h.${Buffer.from(JSON.stringify({ sub, n })).toString("base64url")}.s`;
    await create({}, { authorization: jwt("u-1", 1) });

    const list = (await (await fetch(`${mock.url}/citizen/applications`, { headers: { authorization: jwt("u-1", 2) } })).json()) as unknown[];

    expect(list).toHaveLength(1);
  });

  it.each([
    ["session-over", "GET", "/citizen/applications", 401],
    ["draft-gone", "GET", "/citizen/applications/x", 404],
    ["draft-stale", "PATCH", "/citizen/applications/x", 409],
    ["draft-limit", "POST", "/citizen/applications", 409],
    ["draft-refused", "POST", "/citizen/applications", 400],
    ["draft-too-large", "POST", "/citizen/applications", 413],
    ["api-forbidden", "GET", "/citizen/applications", 403],
    ["api-throttled", "GET", "/citizen/applications", 429],
    ["api-error", "GET", "/citizen/applications", 500]
  ] as const)("should stage %s as a %s %s answering %i", async (scenario, method, path, status) => {
    mock.setScenario(scenario);

    const response = await fetch(`${mock.url}${path}`, { method, headers: { ...JSON_HEADERS, ...AS_ADA }, body: method === "GET" ? undefined : "{}" });

    expect(response.status).toBe(status);
  });
});
