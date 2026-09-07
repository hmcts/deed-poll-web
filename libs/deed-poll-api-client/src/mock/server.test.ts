/**
 * The mock's own routes — the ones outside the contract, which the adapter therefore never exercises.
 *
 * These matter because the e2e suite drives them out of process: if `POST /__mock/scenario` silently
 * did nothing, the payment-failure spec would walk the happy path and pass while proving nothing.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { type RunningMockApi, startMockApi } from "./server.js";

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

    const contractRoute = await fetch(`${mock.url}/applications`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ answers: {}, citizenship: null })
    });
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
  const response = await fetch(`${mock.url}/applications`, {
    method: "POST",
    headers: { "content-type": "application/json" },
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
