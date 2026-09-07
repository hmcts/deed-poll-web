/**
 * A mock `deed-poll-api`, implementing `openapi.yaml` in memory.
 *
 * It exists because the real API is an empty repository, so without it neither `yarn dev` nor the
 * e2e suite can reach the end of the journey. It is a stand-in for the contract, not a prototype of
 * the API: there is no database, no Fees & Pay call and no queue, and it forgets everything when it
 * stops.
 *
 * Three routes are OUTSIDE the contract and exist only here, all under `/__mock` so no route in this
 * file could ever be mistaken for one the real API serves:
 *
 *   POST /__mock/scenario   switch behaviour (see fixtures.ts)
 *   POST /__mock/reset      forget every application
 *   GET  /__mock/pay/{ref}  a stand-in for the GOV.UK Pay card page
 *
 * The pay page carries no amount and no status in its URL, and its Continue link goes to the
 * `return_url` the API was given. That is not cosmetic: it means the e2e suite cannot accidentally
 * prove that a tampered return URL is trusted, because there is nothing in the URL to tamper with.
 *
 * `GET /health` is also outside the contract, so `yarn dev` and Playwright's `webServer` have
 * something to wait for.
 */
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { WireApplication, WireCitizenship, WireDocument, WirePaymentStatusValue } from "../api/wire.js";
import { WIRE_SCHEMAS } from "../api/wire.js";
import { DEFAULT_SCENARIO, isMockScenario, MOCK_FEE, MOCK_SCENARIOS, MOCK_VALIDATION_ERRORS, type MockScenario } from "./fixtures.js";

/** `{year}` is the year the reference was ALLOCATED, so the counter restarts with the calendar. */
const REFERENCE_SERIAL_DIGITS = 6;

/** The statuses an attempt does not move on from. `created` and `pending` are still in flight. */
const SETTLED_PAYMENT_STATUSES: readonly WirePaymentStatusValue[] = ["success", "failed", "cancelled", "error"];

/**
 * Build the mock. Nothing is listening until `listen` is called — `startMockApi` does that.
 *
 * State is closed over rather than module-level so two instances in one test process cannot see each
 * other's applications.
 */
export function createMockApi(options: MockApiOptions = {}): MockApi {
  const applications = new Map<string, MockApplication>();
  const payments = new Map<string, MockPayment>();
  let scenario: MockScenario = options.scenario ?? DEFAULT_SCENARIO;
  let serial = 0;

  const nextReference = () => `KBDP${new Date().getFullYear()}-${String(++serial).padStart(REFERENCE_SERIAL_DIGITS, "0")}`;

  const server = createServer((req, res) => {
    handle(req, res).catch((error) => {
      // A throw here is a bug in the mock, not a scenario. Answering 500 keeps the failing test's
      // message about the assertion rather than about a hung socket.
      send(res, 500, { message: `mock failed: ${error instanceof Error ? error.message : String(error)}` });
    });
  });

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const method = req.method ?? "GET";
    const { pathname } = new URL(req.url ?? "/", "http://localhost");

    if (method === "GET" && pathname === "/health") return send(res, 200, { status: "UP" });

    if (method === "POST" && pathname === "/__mock/scenario") {
      const body = await readJsonBody(req);
      const requested = (body as { scenario?: unknown } | null)?.scenario;
      if (!isMockScenario(requested)) return send(res, 400, { message: `unknown scenario: ${String(requested)}` });
      scenario = requested;
      return send(res, 200, { scenario });
    }

    if (method === "POST" && pathname === "/__mock/reset") {
      applications.clear();
      payments.clear();
      return send(res, 200, { scenario });
    }

    const payPage = pathname.match(/^\/__mock\/pay\/([^/]+)$/);
    if (method === "GET" && payPage) return sendPayPage(res, payments.get(decodeURIComponent(payPage[1])));

    // Everything below is the contract, so everything below is unreachable when the fixture says the
    // API is down — including reads, which is what makes `api-unavailable` a realistic outage.
    if (!MOCK_SCENARIOS[scenario].reachable) return send(res, 503, { message: "deed-poll-api is unavailable" });

    if (method === "POST" && pathname === "/applications") return createDraft(req, res);

    const scoped = pathname.match(/^\/applications\/([^/]+)(\/submit|\/fee|\/payment|\/documents)?$/);
    if (!scoped) return send(res, 404, { message: `no such route: ${method} ${pathname}` });

    const application = applications.get(decodeURIComponent(scoped[1]));
    if (!application) return send(res, 404, { message: "no such application" });

    switch (`${method} ${scoped[2] ?? ""}`) {
      case "GET ":
        return send(res, 200, toWire(application));
      case "POST /submit":
        return submit(res, application);
      case "GET /fee":
        return send(res, 200, MOCK_FEE);
      case "POST /payment":
        return startPayment(req, res, application);
      case "GET /payment":
        return paymentStatus(res, application);
      case "POST /documents":
        return addDocument(req, res, application);
      default:
        return send(res, 404, { message: `no such route: ${method} ${pathname}` });
    }
  }

  async function createDraft(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const parsed = WIRE_SCHEMAS.ApplicationDraft.safeParse(await readJsonBody(req));
    if (!parsed.success) {
      return send(res, 422, { errors: parsed.error.issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })) });
    }

    const application: MockApplication = {
      id: randomUUID(),
      status: "draft",
      answers: parsed.data.answers,
      citizenship: parsed.data.citizenship,
      reference: null,
      createdAt: new Date().toISOString(),
      documents: []
    };
    applications.set(application.id, application);

    return send(res, 201, toWire(application));
  }

  function submit(res: ServerResponse, application: MockApplication): void {
    if (MOCK_SCENARIOS[scenario].submit === "reject") {
      send(res, 422, MOCK_VALIDATION_ERRORS);
      return;
    }

    // A second submit is a conflict and the first reference stands. The real API must behave this way
    // for the same reason: a reference is quoted in correspondence, so it cannot be reissued.
    if (application.reference) {
      send(res, 409, { message: "application has already been submitted" });
      return;
    }

    application.reference = nextReference();
    application.status = "submitted";
    application.submittedAt = new Date().toISOString();

    send(res, 200, {
      id: application.id,
      reference: application.reference,
      status: "submitted",
      submitted_at: application.submittedAt
    });
  }

  async function startPayment(req: IncomingMessage, res: ServerResponse, application: MockApplication): Promise<void> {
    if (!application.reference) return send(res, 409, { message: "application has not been submitted" });

    // A paid application cannot be paid again. The real API must refuse this too — `openapi.yaml` makes
    // it an obligation rather than an assumption, because it is the last line of defence against a
    // double charge and a mock that answers 201 here lets a caller ship without ever meeting the
    // conflict this refusal produces.
    if (application.status === "paid") return send(res, 409, { message: "application has already been paid for" });

    const parsed = WIRE_SCHEMAS.PaymentRequest.safeParse(await readJsonBody(req));
    if (!parsed.success) return send(res, 422, { errors: [{ field: "return_url", message: "return_url is required" }] });

    // A retry reuses the payment reference, mirroring the API's obligation to reuse the service
    // request: a fresh one per attempt would leave orphaned service requests behind.
    const existing = application.paymentReference ? payments.get(application.paymentReference) : undefined;
    const payment: MockPayment = existing ?? { reference: `RC-MOCK-${randomUUID().slice(0, 8)}`, returnUrl: parsed.data.return_url, polls: 0 };
    payment.returnUrl = parsed.data.return_url;
    // A new ATTEMPT on the reused service request: it reads the scenario from the start again and is not
    // bound by the last attempt's outcome. Reusing the service request is not reusing its result.
    payment.polls = 0;
    delete payment.outcome;
    payments.set(payment.reference, payment);
    application.paymentReference = payment.reference;

    return send(res, 201, {
      payment_reference: payment.reference,
      next_url: `${options.publicUrl ?? baseUrl(server)}/__mock/pay/${encodeURIComponent(payment.reference)}`,
      status: "created" satisfies WirePaymentStatusValue
    });
  }

  function paymentStatus(res: ServerResponse, application: MockApplication): void {
    const payment = application.paymentReference ? payments.get(application.paymentReference) : undefined;
    // Not an error: this is what an applicant who abandoned the card page and came back to looks like.
    if (!payment) {
      send(res, 404, { message: "no payment has been started for this application" });
      return;
    }

    const status = payment.outcome ?? nextStatus(payment);
    if (status === "success") application.status = "paid";

    send(res, 200, {
      payment_reference: payment.reference,
      status,
      amount_pence: MOCK_FEE.amount_pence,
      paid_at: status === "success" ? new Date().toISOString() : null
    });
  }

  /**
   * The next status this attempt reports, from the scenario's list, remembering it once it settles.
   *
   * `created` and `pending` are not settled — the point of `payment-success`' `["pending", "success"]` is
   * that a second poll moves on.
   */
  function nextStatus(payment: MockPayment): WirePaymentStatusValue {
    const statuses = MOCK_SCENARIOS[scenario].paymentStatuses;
    const status = statuses[Math.min(payment.polls++, statuses.length - 1)];
    if (SETTLED_PAYMENT_STATUSES.includes(status)) payment.outcome = status;

    return status;
  }

  async function addDocument(req: IncomingMessage, res: ServerResponse, application: MockApplication): Promise<void> {
    const file = parseMultipartFile(await readRawBody(req), req.headers["content-type"] ?? "");
    if (!file) return send(res, 422, { errors: [{ field: "file", message: "no file was uploaded" }] });

    const document: WireDocument = { id: randomUUID(), name: file.name, mime_type: file.mimeType, size: file.size };
    application.documents.push(document);

    return send(res, 201, document);
  }

  return {
    server,
    get scenario() {
      return scenario;
    },
    setScenario(next: MockScenario) {
      scenario = next;
    }
  };
}

/**
 * Listen on `port` and hand back the URL it actually bound to.
 *
 * Port 0 means "any free port", which is what tests use: a fixed port makes two suites racing on one
 * machine fail intermittently, and an intermittent integration failure is the least useful kind.
 */
export async function startMockApi(options: MockApiOptions & { port?: number } = {}): Promise<RunningMockApi> {
  const mock = createMockApi(options);

  await new Promise<void>((resolve, reject) => {
    mock.server.once("error", reject);
    mock.server.listen(options.port ?? 0, () => resolve());
  });

  // Delegated property by property rather than `{ ...mock }`: spreading READS the `scenario` getter
  // once and stores its value, so a scenario switched over HTTP afterwards would never be visible
  // here — and a test asserting the switch had happened would pass while asserting a stale constant.
  return {
    server: mock.server,
    get scenario() {
      return mock.scenario;
    },
    setScenario: mock.setScenario,
    url: baseUrl(mock.server),
    close: () =>
      new Promise<void>((resolve, reject) => {
        mock.server.close((error) => (error ? reject(error) : resolve()));
      })
  };
}

/** The URL a listening server is reachable on. Only meaningful once `listen` has bound. */
function baseUrl(server: Server): string {
  const address = server.address();
  if (address && typeof address === "object") return `http://localhost:${address.port}`;

  return "http://localhost";
}

/**
 * A stand-in for the GOV.UK Pay card page.
 *
 * No card form: what the journey needs to exercise is leaving for a third party and coming back, and
 * the scenario decides what happened while away. Both links go to the same place because the
 * outcome is not the browser's to decide — `GET /payment` is.
 */
function sendPayPage(res: ServerResponse, payment: MockPayment | undefined): void {
  if (!payment) {
    send(res, 404, { message: "no such payment" });
    return;
  }

  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(
    [
      '<!DOCTYPE html><html lang="en"><head><title>Mock card payment</title></head><body>',
      "<h1>Mock card payment</h1>",
      "<p>Standing in for GOV.UK Pay. What happens next is decided by the mock's scenario, not by this page.</p>",
      `<p><a href="${escapeHtml(payment.returnUrl)}">Continue</a></p>`,
      `<p><a href="${escapeHtml(payment.returnUrl)}">Cancel payment</a></p>`,
      "</body></html>"
    ].join("")
  );
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function toWire(application: MockApplication): WireApplication {
  return {
    id: application.id,
    status: application.status,
    answers: application.answers,
    citizenship: application.citizenship,
    reference: application.reference,
    created_at: application.createdAt
  };
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const raw = (await readRawBody(req)).toString("utf8");
  if (!raw) return null;

  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function readRawBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);

  return Buffer.concat(chunks);
}

/**
 * Pull the first file part out of a multipart body.
 *
 * Enough of RFC 7578 to read a filename, a content type and a byte count, which is all the contract
 * returns. Parsed as latin1 so string length equals byte length — decoding a JPEG as UTF-8 would
 * report a size that is neither the file's nor reproducible.
 */
function parseMultipartFile(body: Buffer, contentType: string): ParsedFile | null {
  const boundary = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/);
  if (!boundary) return null;

  const parts = body.toString("latin1").split(`--${boundary[1] ?? boundary[2]}`);
  for (const part of parts) {
    const separator = part.indexOf("\r\n\r\n");
    if (separator === -1) continue;

    const headers = part.slice(0, separator);
    const filename = headers.match(/filename="([^"]*)"/);
    if (!filename) continue;

    const mimeType = headers.match(/content-type:\s*([^\r\n]+)/i);
    // The part's payload ends with the CRLF that precedes the next boundary delimiter.
    const content = part.slice(separator + 4).replace(/\r\n$/, "");

    return { name: filename[1], mimeType: mimeType?.[1].trim() ?? "application/octet-stream", size: Buffer.byteLength(content, "latin1") };
  }

  return null;
}

export interface MockApiOptions {
  scenario?: MockScenario;
  /**
   * Base URL to build `next_url` from. Needed when the mock is behind a different hostname from the
   * one it bound to; in-process tests can leave it unset.
   */
  publicUrl?: string;
}

export interface MockApi {
  server: Server;
  readonly scenario: MockScenario;
  setScenario(scenario: MockScenario): void;
}

export interface RunningMockApi extends MockApi {
  url: string;
  close(): Promise<void>;
}

interface MockApplication {
  id: string;
  status: "draft" | "submitted" | "paid";
  answers: Record<string, string | string[] | Record<string, string>>;
  citizenship: WireCitizenship | null;
  reference: string | null;
  createdAt: string;
  submittedAt?: string;
  paymentReference?: string;
  documents: WireDocument[];
}

interface MockPayment {
  reference: string;
  returnUrl: string;
  /** How many times status has been asked for, which is how `payment-success` becomes pending-then-paid. */
  polls: number;
  /**
   * The status this attempt SETTLED on, once it reached one.
   *
   * Recorded rather than re-derived from the scenario on every poll, because a settled payment does not
   * change its answer: a real provider's failed payment does not become successful, and re-deriving let
   * a scenario switch retroactively rewrite an attempt that had already failed.
   */
  outcome?: WirePaymentStatusValue;
}

interface ParsedFile {
  name: string;
  mimeType: string;
  size: number;
}
