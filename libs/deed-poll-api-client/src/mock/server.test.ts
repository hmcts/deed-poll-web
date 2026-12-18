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
  it("should forget applications so one test's draft cannot be read by the next", async () => {
    const id = await draftId();

    await fetch(`${mock.url}/__mock/reset`, { method: "POST" });

    const response = await fetch(`${mock.url}/citizen/applications/${id}`, { headers: AS_ADA });
    expect(response.status).toBe(404);
  });
});

describe("POST /__mock/seed", () => {
  it("should give every seed fixture to the next citizen to call, one submitted application per status", async () => {
    await seed();

    const mine = await listAs(AS_ADA, "?include=submitted");
    const theirs = await listAs(AS_GRACE, "?include=submitted");

    expect(mine.map((application) => application.status)).toEqual([
      "RETURNED",
      "ENROLLED",
      "BEING_ENROLLED",
      "SIGNATURE_NEEDED",
      "BEING_CONSIDERED",
      "RECEIVED",
      "MORE_INFORMATION_NEEDED",
      "CONFIRMATION_NEEDED",
      "IN_PROGRESS",
      "IN_PROGRESS",
      "IN_PROGRESS"
    ]);
    expect(theirs).toEqual([]);
  });

  it("should seed only the fixtures named, newest last", async () => {
    await seed(["draft", "received"]);

    const mine = await listAs(AS_ADA, "?include=submitted");

    expect(mine.map((application) => application.title)).toEqual(["Morgan Cedar", "Alex Sam Taylor"]);
  });

  it("should seed a usual figure, a step taking longer than usual, and no figure on every other application", async () => {
    await seed();

    const mine = await listAs(AS_ADA, "?include=submitted");
    const nextSteps = Object.fromEntries(mine.map((application) => [application.status, application.next_step]));

    expect(nextSteps).toMatchObject({
      RECEIVED: { usual_days: 14, longer_than_usual: false },
      BEING_CONSIDERED: { usual_days: 28, longer_than_usual: true },
      ENROLLED: null,
      IN_PROGRESS: null
    });
    expect(mine.filter((application) => application.next_step !== null)).toHaveLength(2);
  });

  it("should seed drafts a citizen can read and continue", async () => {
    await seed(["draft"]);
    const [listed] = await listAs(AS_ADA);

    const read = await fetch(`${mock.url}/citizen/applications/${listed.id}`, { headers: AS_ADA });

    expect(read.status).toBe(200);
    await expect(read.json()).resolves.toMatchObject({ answers: { journeytype_radios_1: "Adult" }, progress: ["/journeytype", "/ajyourself", "/ajnewname"] });
  });

  it("should refuse a name that is not a seed fixture", async () => {
    const response = await seed(["draft", "toString"]);

    expect(response.status).toBe(400);
    expect(await listAs(AS_ADA, "?include=submitted")).toEqual([]);
  });

  it("should forget seeds no citizen has claimed on reset", async () => {
    await seed(["draft"]);
    await fetch(`${mock.url}/__mock/reset`, { method: "POST" });

    expect(await listAs(AS_ADA)).toEqual([]);
  });
});

describe("GET /citizen/applications", () => {
  it("should list drafts only without include, and refuse any include but submitted", async () => {
    await seed(["draft", "received"]);

    const drafts = await listAs(AS_ADA);
    const refused = await fetch(`${mock.url}/citizen/applications?include=everything`, { headers: AS_ADA });

    expect(drafts.map((application) => application.status)).toEqual(["IN_PROGRESS"]);
    expect(refused.status).toBe(400);
  });

  it("should describe a draft as continuable, deletable and unpaid, with its kind and title", async () => {
    await seed(["draft"]);

    const [draft] = await listAs(AS_ADA);

    expect(draft).toMatchObject({
      kind: "adult",
      title: "Alex Sam Taylor",
      status: "IN_PROGRESS",
      action: "CONTINUE",
      submitted_at: null,
      reference: null,
      deletable: true,
      paid: false
    });
    expect(draft.expires_at).toEqual(expect.any(String));
  });

  it("should give an untitled draft a null title", async () => {
    await seed(["untitled-draft"]);

    const [draft] = await listAs(AS_ADA);

    expect(draft).toMatchObject({ kind: "minor", title: null });
  });

  it("should title a minor draft by the minor's new name when the journey type is Minor", async () => {
    await fetch(`${mock.url}/citizen/applications`, {
      method: "POST",
      headers: { "content-type": "application/json", ...AS_ADA },
      body: JSON.stringify({
        answers: { journeytype_radios_1: "Minor", minorsnewname_text_1: "Robin", minorsnewname_text_3: "Ash", ajnewname_text_1: "Ada" },
        citizenship: null
      })
    });

    const [draft] = await listAs(AS_ADA);

    expect(draft).toMatchObject({ kind: "minor", title: "Robin Ash" });
  });

  it("should describe a paid draft as paid and not deletable", async () => {
    await seed(["paid-draft"]);

    const [draft] = await listAs(AS_ADA);

    expect(draft).toMatchObject({ action: "CONTINUE", paid: true, deletable: false });
  });

  it("should describe a submitted application with its reference and no draft dates or actions", async () => {
    await seed(["enrolled"]);

    const [application] = await listAs(AS_ADA, "?include=submitted");

    expect(application).toMatchObject({
      status: "ENROLLED",
      action: "NONE",
      updated_at: null,
      expires_at: null,
      submitted_at: expect.any(String),
      reference: expect.stringMatching(/^KBDP\d{4}-\d+$/),
      deletable: false,
      paid: false
    });
  });

  it("should list an application submitted through the journey as RECEIVED", async () => {
    const id = await paidDraftId();
    await submit(id);

    const [application] = await listAs(AS_ADA, "?include=submitted");

    expect(application).toMatchObject({ id, status: "RECEIVED", action: "NONE", next_step: null });
  });

  it("should not offer a delete while a payment is unfinished, and should once it ended unpaid", async () => {
    mock.setScenario("payment-pending");
    const pending = await draftId();
    await startPayment(pending);
    mock.setScenario("payment-failure");
    const failed = await draftId();
    await startPayment(failed);
    await paymentStateOf(failed);
    mock.setScenario("payment-pending");

    const listed = await listAs(AS_ADA);

    expect(listed.find((application) => application.id === pending)?.deletable).toBe(false);
    expect(listed.find((application) => application.id === failed)?.deletable).toBe(true);
  });

  it("should show the payment's last read status, not the scenario's next one, as the api's stored status", async () => {
    mock.setScenario("payment-success");
    const id = await draftId();
    await startPayment(id);

    const beforeAnyRead = (await listAs(AS_ADA)).find((application) => application.id === id);
    await paymentStateOf(id);
    const afterAStartedRead = (await listAs(AS_ADA)).find((application) => application.id === id);
    mock.setScenario("payment-failure");
    const afterAScenarioSwitch = (await listAs(AS_ADA)).find((application) => application.id === id);

    expect(beforeAnyRead).toMatchObject({ paid: false, deletable: false });
    expect(afterAStartedRead).toMatchObject({ paid: false, deletable: false });
    expect(afterAScenarioSwitch).toMatchObject({ paid: false, deletable: false });
  });
});

describe("DELETE /citizen/applications/{id}", () => {
  it("should refuse a draft that holds a payment with 409 HOLDS_PAYMENT and keep it", async () => {
    await seed(["paid-draft"]);
    const [draft] = await listAs(AS_ADA);

    const response = await fetch(`${mock.url}/citizen/applications/${draft.id}`, { method: "DELETE", headers: AS_ADA });
    const read = await fetch(`${mock.url}/citizen/applications/${draft.id}`, { headers: AS_ADA });

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({ error: expect.any(String), code: "HOLDS_PAYMENT" });
    expect(read.status).toBe(200);
  });

  it("should answer a submitted application with 404", async () => {
    await seed(["received"]);
    const [application] = await listAs(AS_ADA, "?include=submitted");

    const response = await fetch(`${mock.url}/citizen/applications/${application.id}`, { method: "DELETE", headers: AS_ADA });

    expect(response.status).toBe(404);
  });
});

describe("GET /__mock/pay/{reference}", () => {
  it("should send the browser to the return path with the draft's id, and nothing else, as GOV.UK Pay does", async () => {
    const id = await draftId();
    const { nextUrl } = (await (await startPayment(id)).json()) as { nextUrl: string };

    const page = await fetch(nextUrl, { redirect: "manual" });

    expect(page.status).toBe(303);
    expect(page.headers.get("location")).toBe(`http://localhost:3000/payment-return/${id}`);
  });

  it("should use the return URL it is configured with", async () => {
    const configured = await startMockApi({ returnUrl: "https://web.test/payment-return/" });
    try {
      const id = await draftId(configured.url);
      const { nextUrl } = (await (await startPayment(id, AS_ADA, configured.url)).json()) as { nextUrl: string };

      const page = await fetch(nextUrl, { redirect: "manual" });

      expect(page.headers.get("location")).toBe(`https://web.test/payment-return/${id}`);
    } finally {
      await configured.close();
    }
  });

  it("should answer 404 for a payment reference it never issued", async () => {
    const page = await fetch(`${mock.url}/__mock/pay/mock-nonexistent`, { redirect: "manual" });

    expect(page.status).toBe(404);
  });
});

describe("POST /citizen/applications/{id}/payment", () => {
  it("should answer 201 with a nextUrl to the stand-in card page", async () => {
    const response = await startPayment(await draftId());
    const body = (await response.json()) as { nextUrl: string; state: string; amountPence: number };

    expect(response.status).toBe(201);
    expect(body.state).toBe("created");
    expect(body.nextUrl).toMatch(new RegExp(`^${mock.url}/__mock/pay/`));
    expect(body.amountPence).toEqual(expect.any(Number));
  });

  it("should answer 200 with the same nextUrl and create nothing while the payment is unfinished", async () => {
    mock.setScenario("payment-pending");
    const id = await draftId();
    const first = (await (await startPayment(id)).json()) as { nextUrl: string };

    const second = await startPayment(id);

    expect(second.status).toBe(200);
    await expect(second.json()).resolves.toMatchObject({ nextUrl: first.nextUrl, state: "started" });
  });

  it("should answer 200 success with no nextUrl once paid, so a refresh cannot charge twice", async () => {
    const id = await draftId();
    await startPayment(id);
    await paymentStateOf(id);

    const again = await startPayment(id);

    expect(again.status).toBe(200);
    await expect(again.json()).resolves.toMatchObject({ state: "success", nextUrl: null });
  });

  it("should replace a payment that ended unpaid, without rewriting the one that failed", async () => {
    mock.setScenario("payment-failure");
    const id = await draftId();
    await startPayment(id);
    const failed = await paymentStateOf(id);

    // What the e2e retry does. The finished payment keeps its answer, and only a NEW one reads the new scenario.
    mock.setScenario("happy-path");
    const afterSwitch = await paymentStateOf(id);
    const retry = await startPayment(id);
    const afterRetry = await paymentStateOf(id);

    expect(failed).toBe("failed");
    expect(afterSwitch).toBe("failed");
    expect(retry.status).toBe(201);
    expect(afterRetry).toBe("success");
  });

  it("should answer another citizen's draft with 404", async () => {
    const response = await startPayment(await draftId(), AS_GRACE);

    expect(response.status).toBe(404);
  });
});

describe("GET /citizen/applications/{id}/payment", () => {
  it("should answer not_started, not 404, for a draft with no payment", async () => {
    const response = await fetch(`${mock.url}/citizen/applications/${await draftId()}/payment`, { headers: AS_ADA });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ state: "not_started", nextUrl: null, amountPence: null });
  });

  it("should stay started under payment-pending until the scenario says otherwise", async () => {
    mock.setScenario("payment-pending");
    const id = await draftId();
    await startPayment(id);
    const first = await paymentStateOf(id);
    const second = await paymentStateOf(id);

    mock.setScenario("happy-path");
    const told = await paymentStateOf(id);

    expect([first, second]).toEqual(["started", "started"]);
    expect(told).toBe("success");
  });

  it("should answer started twice and then success under payment-success", async () => {
    mock.setScenario("payment-success");
    const id = await draftId();
    await startPayment(id);

    const states = [await paymentStateOf(id), await paymentStateOf(id), await paymentStateOf(id)];

    expect(states).toEqual(["started", "started", "success"]);
  });
});

describe("POST /citizen/applications/{id}/submit", () => {
  it("should answer 402 until the payment is success", async () => {
    mock.setScenario("payment-pending");
    const id = await draftId();
    const unpaid = await submit(id);
    await startPayment(id);
    const started = await submit(id);

    expect(unpaid.status).toBe(402);
    expect(started.status).toBe(402);
  });

  it("should answer 201 with a KBDP reference once paid, then 200 with the same one on replay", async () => {
    const id = await paidDraftId();

    const first = await submit(id);
    const replay = await submit(id);
    const firstBody = (await first.json()) as { reference: string };

    expect(first.status).toBe(201);
    expect(firstBody.reference).toMatch(new RegExp(`^KBDP${new Date().getFullYear()}-\\d{6}$`));
    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toEqual({ reference: firstBody.reference });
  });

  it("should allocate a distinct serial per application", async () => {
    const first = (await (await submit(await paidDraftId())).json()) as { reference: string };
    const second = (await (await submit(await paidDraftId())).json()) as { reference: string };

    expect(second.reference).not.toBe(first.reference);
  });

  it("should answer 404 on both payment routes once submitted", async () => {
    const id = await paidDraftId();
    await submit(id);

    const read = await fetch(`${mock.url}/citizen/applications/${id}/payment`, { headers: AS_ADA });
    const start = await startPayment(id);

    expect(read.status).toBe(404);
    expect(start.status).toBe(404);
  });

  it("should hide a submitted draft from the draft routes, as the api does, while its replay still answers", async () => {
    const id = await paidDraftId();
    await submit(id);

    const read = await fetch(`${mock.url}/citizen/applications/${id}`, { headers: AS_ADA });
    const list = (await (await fetch(`${mock.url}/citizen/applications`, { headers: AS_ADA })).json()) as { id: string }[];
    const replay = await submit(id);

    expect(read.status).toBe(404);
    expect(list.map((listed) => listed.id)).not.toContain(id);
    expect(replay.status).toBe(200);
  });

  it("should answer 400 naming a journey field under validation-rejection", async () => {
    mock.setScenario("validation-rejection");
    const id = await paidDraftId();

    const response = await submit(id);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ errors: [{ field: "ajnewname_text_1" }] });
  });

  it("should answer another citizen's draft with 404", async () => {
    const response = await submit(await paidDraftId(), AS_GRACE);

    expect(response.status).toBe(404);
  });
});

function seed(applications?: string[]): Promise<Response> {
  return fetch(`${mock.url}/__mock/seed`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(applications === undefined ? {} : { applications })
  });
}

async function listAs(headers: Record<string, string>, query = ""): Promise<ListedApplication[]> {
  return (await (await fetch(`${mock.url}/citizen/applications${query}`, { headers })).json()) as ListedApplication[];
}

async function draftId(baseUrl = mock.url): Promise<string> {
  const response = await fetch(`${baseUrl}/citizen/applications`, {
    method: "POST",
    headers: { "content-type": "application/json", ...AS_ADA },
    body: JSON.stringify({ answers: { ajnewname_text_1: "Ada Lovelace" }, citizenship: null })
  });
  const { id } = (await response.json()) as { id: string };

  return id;
}

/** A draft whose payment the happy path has reported `success`. */
async function paidDraftId(): Promise<string> {
  const id = await draftId();
  await startPayment(id);
  await paymentStateOf(id);

  return id;
}

function startPayment(id: string, headers: Record<string, string> = AS_ADA, baseUrl = mock.url): Promise<Response> {
  return fetch(`${baseUrl}/citizen/applications/${id}/payment`, { method: "POST", headers });
}

function submit(id: string, headers: Record<string, string> = AS_ADA): Promise<Response> {
  return fetch(`${mock.url}/citizen/applications/${id}/submit`, { method: "POST", headers });
}

async function paymentStateOf(id: string): Promise<string> {
  const response = await fetch(`${mock.url}/citizen/applications/${id}/payment`, { headers: AS_ADA });
  const { state } = (await response.json()) as { state: string };

  return state;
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

  it("should answer 409 TOO_MANY_DRAFTS for a fourth open draft, and create nothing", async () => {
    for (let i = 0; i < 3; i++) await create({});

    const response = await create({});

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ code: "TOO_MANY_DRAFTS" });
    expect(await listAs(AS_ADA)).toHaveLength(3);
  });

  it("should not count a submitted application against the three open drafts", async () => {
    await submit(await paidDraftId());
    for (let i = 0; i < 2; i++) await create({});

    const response = await create({});

    expect(response.status).toBe(201);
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

  it("should keep serving drafts under payments-unavailable, failing only a payment start", async () => {
    mock.setScenario("payments-unavailable");

    const list = await fetch(`${mock.url}/citizen/applications`, { headers: { ...JSON_HEADERS, ...AS_ADA } });
    const read = await fetch(`${mock.url}/citizen/applications/x/payment`, { headers: { ...JSON_HEADERS, ...AS_ADA } });

    expect(list.status).toBe(200);
    expect(read.status).toBe(404);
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
    ["api-error", "GET", "/citizen/applications", 500],
    ["session-over", "POST", "/citizen/applications/x/payment", 401],
    ["draft-gone", "GET", "/citizen/applications/x/payment", 404],
    ["draft-gone", "POST", "/citizen/applications/x/submit", 404],
    ["api-error", "POST", "/citizen/applications/x/submit", 500],
    ["payments-unavailable", "POST", "/citizen/applications/x/payment", 503],
    ["session-over", "GET", "/citizen/applications/x/documents", 401],
    ["draft-gone", "POST", "/citizen/applications/x/documents", 404],
    ["api-error", "DELETE", "/citizen/applications/x/documents/f", 500]
  ] as const)("should stage %s as a %s %s answering %i", async (scenario, method, path, status) => {
    mock.setScenario(scenario);

    const response = await fetch(`${mock.url}${path}`, { method, headers: { ...JSON_HEADERS, ...AS_ADA }, body: method === "GET" ? undefined : "{}" });

    expect(response.status).toBe(status);
  });
});

describe("the citizen document operations", () => {
  const SUPPORTING = "ajuploadsupporting_multiupload_1";
  const CONSENT = "consentlettertolodgeonbehalfofanadult_multiupload_1";
  const MINOR_CONSENT = "minorsconsentletter_multiupload_1";

  function upload(id: string, options: UploadOptions = {}): Promise<Response> {
    const form = new FormData();
    if (options.field !== null) form.append("field", options.field ?? SUPPORTING);
    form.append("file", new Blob([options.bytes ?? new Uint8Array([1, 2, 3])], { type: options.type ?? "application/pdf" }), options.name ?? "deed.pdf");
    const key = options.key === undefined ? crypto.randomUUID() : options.key;

    return fetch(`${mock.url}/citizen/applications/${id}/documents`, {
      method: "POST",
      headers: { ...(options.headers ?? AS_ADA), ...(key === null ? {} : { "idempotency-key": key }) },
      body: form
    });
  }

  function list(id: string, headers: Record<string, string> = AS_ADA): Promise<Response> {
    return fetch(`${mock.url}/citizen/applications/${id}/documents`, { headers });
  }

  function remove(id: string, documentId: string, headers: Record<string, string> = AS_ADA): Promise<Response> {
    return fetch(`${mock.url}/citizen/applications/${id}/documents/${documentId}`, { method: "DELETE", headers });
  }

  function refuseNextUpload(code: string): Promise<Response> {
    return fetch(`${mock.url}/__mock/refuse-upload`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) });
  }

  it("should store a file's metadata, list it and remove it", async () => {
    const id = await draftId();

    const stored = await upload(id, { name: "passport.png", type: "image/png", bytes: new Uint8Array(5) });
    const document = (await stored.json()) as { id: string };
    const listed = await (await list(id)).json();
    const removed = await remove(id, document.id);
    const after = await (await list(id)).json();

    expect(stored.status).toBe(201);
    expect(listed).toEqual([{ id: document.id, field: SUPPORTING, name: "passport.png", mime_type: "image/png", size_bytes: 5 }]);
    expect(removed.status).toBe(204);
    expect(after).toEqual([]);
  });

  it("should answer a replay of the same key and file with 200 and the same body, storing nothing", async () => {
    const id = await draftId();
    const key = crypto.randomUUID();

    const first = await upload(id, { key });
    const replay = await upload(id, { key });
    const reused = await upload(id, { key, bytes: new Uint8Array([9]) });

    expect(first.status).toBe(201);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(await first.json());
    expect(reused.status).toBe(409);
    await expect(reused.json()).resolves.toMatchObject({ code: "OPERATION_REUSED" });
    expect(await (await list(id)).json()).toHaveLength(1);
  });

  it("should answer 204 again for a file already removed, and 404 for one never on the draft", async () => {
    const id = await draftId();
    const { id: documentId } = (await (await upload(id)).json()) as { id: string };
    await remove(id, documentId);

    expect((await remove(id, documentId)).status).toBe(204);
    expect((await remove(id, "never")).status).toBe(404);
  });

  it("should refuse another citizen's draft with 404 on every document operation", async () => {
    const id = await draftId();
    const { id: documentId } = (await (await upload(id)).json()) as { id: string };

    expect((await upload(id, { headers: AS_GRACE })).status).toBe(404);
    expect((await list(id, AS_GRACE)).status).toBe(404);
    expect((await remove(id, documentId, AS_GRACE)).status).toBe(404);
    expect(await (await list(id)).json()).toHaveLength(1);
  });

  it("should store and list a file under the minor's consent letter field", async () => {
    const id = await draftId();

    const stored = await upload(id, { field: MINOR_CONSENT, name: "minor-consent.pdf" });
    const listed = await (await list(id)).json();

    expect(stored.status).toBe(201);
    expect(listed).toEqual([expect.objectContaining({ field: MINOR_CONSENT, name: "minor-consent.pdf" })]);
  });

  it("should store and list a file under the court-consideration evidence field", async () => {
    const id = await draftId();

    const stored = await upload(id, { field: "courtconsiderationdocuments_multiupload_1", name: "police-report.pdf" });
    const listed = await (await list(id)).json();

    expect(stored.status).toBe(201);
    expect(listed).toEqual([expect.objectContaining({ field: "courtconsiderationdocuments_multiupload_1", name: "police-report.pdf" })]);
  });

  it("should refuse a submitted application's documents with 404", async () => {
    const id = await paidDraftId();
    await submit(id);

    expect((await list(id)).status).toBe(404);
  });

  it("should refuse the eleventh file on a field with 409 DOCUMENT_LIMIT_FIELD, and still take one on the other field", async () => {
    const id = await draftId();
    for (let i = 0; i < 10; i++) expect((await upload(id)).status).toBe(201);

    const eleventh = await upload(id);
    const otherField = await upload(id, { field: CONSENT });

    expect(eleventh.status).toBe(409);
    await expect(eleventh.json()).resolves.toMatchObject({ code: "DOCUMENT_LIMIT_FIELD" });
    expect(otherField.status).toBe(201);
  });

  it.each([
    ["a type outside the api's five", { type: "application/msword" }, 400, "DOCUMENT_TYPE"],
    ["a file over 7 MB", { bytes: new Uint8Array(7 * 1024 * 1024 + 1) }, 400, "DOCUMENT_TOO_LARGE"],
    ["an empty file", { bytes: new Uint8Array(0) }, 400, "DOCUMENT_EMPTY"]
  ] as const)("should refuse %s with %i %s", async (_label, options, status, code) => {
    const id = await draftId();

    const response = await upload(id, options);

    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toMatchObject({ code });
  });

  it.each([
    ["no Idempotency-Key", { key: null }],
    ["no field", { field: null }],
    ["a field that is not an upload question", { field: "ajnewname_text_1" }]
  ] as const)("should refuse an upload with %s with a 400 carrying no code", async (_label, options) => {
    const id = await draftId();

    const response = await upload(id, options);

    expect(response.status).toBe(400);
    expect(await response.json()).not.toHaveProperty("code");
  });

  it.each([
    ["DOCUMENT_CONTENT", 400],
    ["DOCUMENT_LIMIT_CITIZEN", 409],
    ["DOCUMENT_CAPACITY", 409],
    ["DOCUMENT_UPLOAD_UNAVAILABLE", 503]
  ] as const)("should refuse only the next upload with a staged %s, answering %i", async (code, status) => {
    const id = await draftId();
    await refuseNextUpload(code);

    const refused = await upload(id);
    const next = await upload(id);

    expect(refused.status).toBe(status);
    await expect(refused.json()).resolves.toMatchObject({ code });
    expect(next.status).toBe(201);
  });

  it("should reject an unknown code for the refusal seed, and forget a staged refusal on reset", async () => {
    const unknown = await refuseNextUpload("DOCUMENT_ON_FIRE");
    await refuseNextUpload("DOCUMENT_CONTENT");
    await fetch(`${mock.url}/__mock/reset`, { method: "POST" });

    const response = await upload(await draftId());

    expect(unknown.status).toBe(400);
    expect(response.status).toBe(201);
  });

  it("should forget a draft's files when the draft is deleted", async () => {
    const id = await draftId();
    await upload(id);

    await fetch(`${mock.url}/citizen/applications/${id}`, { method: "DELETE", headers: AS_ADA });

    expect((await list(id)).status).toBe(404);
  });
});

interface ListedApplication {
  id: string;
  kind: string | null;
  title: string | null;
  status: string;
  action: string;
  updated_at: string | null;
  expires_at: string | null;
  submitted_at: string | null;
  reference: string | null;
  deletable: boolean;
  paid: boolean;
  next_step: { usual_days: number; longer_than_usual: boolean } | null;
}

interface UploadOptions {
  field?: string | null;
  name?: string;
  type?: string;
  bytes?: Uint8Array<ArrayBuffer>;
  key?: string | null;
  headers?: Record<string, string>;
}
