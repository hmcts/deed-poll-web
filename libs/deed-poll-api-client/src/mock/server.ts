/**
 * A mock `deed-poll-api`, implementing `openapi.yaml` in memory.
 *
 * It exists because no deployed api is reachable from local work or the e2e suite. It is a stand-in for the
 * contract, not a prototype of the API: there is no database, no GOV.UK Pay call and no queue, and it forgets
 * everything when it stops.
 *
 * These routes are OUTSIDE the contract and exist only here, all under `/__mock` so no route in this
 * file could ever be mistaken for one the real API serves:
 *
 *   POST /__mock/scenario       switch behaviour (see fixtures.ts)
 *   POST /__mock/reset          forget every application
 *   POST /__mock/seed           stage applications for the next citizen to call (see fixtures.ts)
 *   POST /__mock/refuse-upload  make the next upload answer `{"code": X}`, once (see fixtures.ts)
 *   GET  /__mock/pay/{ref}      a stand-in for the GOV.UK Pay card page
 *
 * Uploaded files are held as metadata only: the bytes are counted and hashed, then dropped.
 *
 * The pay page carries no amount and no state in its URL, and it sends the browser straight on to the
 * return path the api is configured with, plus `/{draftId}`, as GOV.UK Pay does. There is nothing in the URL
 * to tamper with, so the e2e suite cannot accidentally prove that a tampered return URL is trusted.
 *
 * `GET /health` is also outside the contract, so `yarn dev` and Playwright's `webServer` have
 * something to wait for.
 */
import { createHash, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type {
  WireApplicationSummary,
  WireCitizenDocument,
  WireCitizenNextStep,
  WireCitizenship,
  WireDocumentErrorCode,
  WireDraft,
  WirePaymentResponse,
  WirePaymentState
} from "../api/wire.js";
import { WIRE_SCHEMAS } from "../api/wire.js";
import {
  type ApplicationStatus,
  type CitizenFailure,
  type CitizenOperation,
  DEFAULT_SCENARIO,
  isDocumentErrorCode,
  isMockScenario,
  isMockSeedApplication,
  MOCK_AMOUNT_PENCE,
  MOCK_CITIZEN_FAILURES,
  MOCK_SCENARIOS,
  MOCK_SEED_APPLICATIONS,
  MOCK_UPLOAD_REFUSALS,
  MOCK_VALIDATION_ERRORS,
  type MockScenario,
  type MockSeedName
} from "./fixtures.js";

/** How long a draft is kept: the Delivery Manager setting, 30 days to start. */
const DRAFT_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_DRAFTS_PER_CITIZEN = 3;
const MAX_ANSWERS_BYTES = 64 * 1024;
const MAX_PROGRESS_NAMES = 200;
const MAX_PROGRESS_NAME_LENGTH = 128;
const FIELD_NAME_PATTERN = /^[a-z0-9_]{1,64}$/;
const NEW_NAME_FIELDS = ["ajnewname_text_1", "ajnewname_text_2", "ajnewname_text_3"];
const MINOR_NEW_NAME_FIELDS = ["minorsnewname_text_1", "minorsnewname_text_2", "minorsnewname_text_3"];
const KINDS: Record<string, "adult" | "minor"> = { Adult: "adult", Minor: "minor" };

/** The api's file rules (phase 5a): its five types, 7 MB a file, and the per-question, per-draft and per-citizen limits. */
const DOCUMENT_FIELDS: readonly string[] = [
  "ajuploadsupporting_multiupload_1",
  "consentlettertolodgeonbehalfofanadult_multiupload_1",
  "minorsconsentletter_multiupload_1",
  "courtconsiderationdocuments_multiupload_1"
];
const DOCUMENT_MIME_TYPES: readonly string[] = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/tiff",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
];
const MB = 1024 * 1024;
const MAX_DOCUMENT_BYTES = 7 * MB;
const MAX_DOCUMENTS_PER_FIELD = 10;
const MAX_DOCUMENTS_PER_DRAFT = 20;
const MAX_DRAFT_DOCUMENT_BYTES = 140 * MB;
const MAX_CITIZEN_DOCUMENT_BYTES = 210 * MB;

/** `{year}` is the year the reference was ALLOCATED, so the counter restarts with the calendar. */
const REFERENCE_SERIAL_DIGITS = 6;

/** Where GOV.UK Pay sends the citizen back to, before `/{draftId}`: the api's configuration, not the caller's. */
const DEFAULT_RETURN_URL = "http://localhost:3000/payment-return";

/** The states a payment does not move on from. */
const FINISHED_PAYMENT_STATES: readonly WirePaymentState[] = ["success", "failed", "cancelled", "error"];

/** The states a payment that ended unpaid is in, and so the ones a new start replaces. */
const UNPAID_PAYMENT_STATES: readonly WirePaymentState[] = ["failed", "cancelled", "error"];

/** The states in which the card page can still be used, so the only ones that carry a `nextUrl`. */
const PAYABLE_PAYMENT_STATES: readonly WirePaymentState[] = ["created", "started"];

/**
 * Build the mock. Nothing is listening until `listen` is called — `startMockApi` does that.
 *
 * State is closed over rather than module-level so two instances in one test process cannot see each
 * other's applications.
 */
export function createMockApi(options: MockApiOptions = {}): MockApi {
  const applications = new Map<string, MockApplication>();
  const payments = new Map<string, MockPayment>();
  // Seeded applications wait here until a citizen operation names their owner: the mock cannot know the bearer a
  // test's IDAM sign-in will be issued.
  let unclaimed: MockSeedName[] = [];
  let scenario: MockScenario = options.scenario ?? DEFAULT_SCENARIO;
  // What the next upload answers instead of being stored, then forgotten.
  let refuseNextUpload: WireDocumentErrorCode | null = null;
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
      unclaimed = [];
      refuseNextUpload = null;
      return send(res, 200, { scenario });
    }

    if (method === "POST" && pathname === "/__mock/refuse-upload") {
      const code = ((await readJsonBody(req)) as { code?: unknown } | null)?.code;
      if (!isDocumentErrorCode(code)) return send(res, 400, { message: `unknown document code: ${String(code)}` });
      refuseNextUpload = code;
      return send(res, 200, { code });
    }

    if (method === "POST" && pathname === "/__mock/seed") {
      const requested = ((await readJsonBody(req)) as { applications?: unknown } | null)?.applications ?? Object.keys(MOCK_SEED_APPLICATIONS);
      if (!Array.isArray(requested) || !requested.every(isMockSeedApplication)) return send(res, 400, { message: "applications must name seed fixtures" });
      unclaimed = [...unclaimed, ...requested];
      return send(res, 200, { seeded: requested });
    }

    const payPage = pathname.match(/^\/__mock\/pay\/([^/]+)$/);
    if (method === "GET" && payPage) return sendPayPage(res, payments.get(decodeURIComponent(payPage[1])), options.returnUrl ?? DEFAULT_RETURN_URL);

    // Everything below is the contract, so everything below is unreachable when the fixture says the
    // API is down — including reads, which is what makes `api-unavailable` a realistic outage.
    if (!MOCK_SCENARIOS[scenario].reachable) return send(res, 503, { message: "deed-poll-api is unavailable" });

    const citizen = pathname.match(/^\/citizen\/applications(?:\/([^/]+)(\/payment|\/submit|\/documents(?:\/([^/]+))?)?)?$/);
    if (!citizen) return send(res, 404, { message: `no such route: ${method} ${pathname}` });

    const decode = (part: string | undefined) => (part === undefined ? undefined : decodeURIComponent(part));
    return citizenRoute(req, res, method, decode(citizen[1]), citizen[2], decode(citizen[3]));
  }

  /**
   * The citizen operations. Owner-scoped by the bearer, as the api scopes by its `uid`: another citizen's
   * draft is the same 404 as an unknown one, so a test cannot pass by reading someone else's.
   */
  async function citizenRoute(
    req: IncomingMessage,
    res: ServerResponse,
    method: string,
    id: string | undefined,
    sub: string | undefined,
    documentId: string | undefined
  ): Promise<void> {
    const operation = citizenOperation(method, id, sub, documentId);
    if (!operation) return send(res, 404, { message: `no such route: ${method} ${req.url}` });

    const staged = stagedFailure(operation);
    if (staged) return send(res, staged.status, staged.body, staged.headers);

    const owner = ownerOf(req.headers.authorization);
    if (!owner) return send(res, 401, { error: "Unauthorized" });

    const now = Date.now();
    claimSeeded(owner, now);
    // A submitted application is a case and does not expire; a draft does.
    const mine = [...applications.values()].filter(
      (application) => application.owner === owner && (application.submittedAt !== null || application.expiresAt > now)
    );
    // A submitted draft is a case now: the api's draft queries all read `submitted_at IS NULL`, so it is not
    // read, saved, deleted or counted, only listed with `include=submitted`, and the submit replay still finds it.
    const open = mine.filter((application) => application.submittedAt === null);

    if (operation === "list") {
      const include = new URL(req.url ?? "/", "http://localhost").searchParams.get("include");
      if (include !== null && include !== "submitted") return send(res, 400, { error: "include must be submitted" });

      const listed = include === "submitted" ? mine : open;
      // Newest first by `updated_at`, or `submitted_at` once submitted, then id, as the api orders them.
      const newest = [...listed].sort((a, b) => listedAt(b) - listedAt(a) || a.id.localeCompare(b.id));
      return send(
        res,
        200,
        newest.map((application) => toSummaryWire(application))
      );
    }

    if (operation === "create") {
      const content = checkContent(await readJsonBody(req), "create");
      if (!content.ok) return send(res, content.status, content.body);
      if (open.length >= MAX_DRAFTS_PER_CITIZEN) return send(res, 409, { error: "Too many saved applications", code: "TOO_MANY_DRAFTS" });

      const application: MockApplication = {
        id: randomUUID(),
        owner,
        citizenStatus: "IN_PROGRESS",
        submittedAt: null,
        answers: content.answers,
        progress: content.progress ?? [],
        citizenship: content.citizenship ?? null,
        revision: 1,
        reference: null,
        createdAt: now,
        updatedAt: now,
        expiresAt: now + DRAFT_LIFETIME_MS,
        documents: [],
        removedDocumentIds: [],
        idempotency: new Map(),
        nextStep: null
      };
      applications.set(application.id, application);

      return send(res, 201, toDraftWire(application));
    }

    const draft = (operation === "submit" ? mine : open).find((application) => application.id === id);
    if (!draft) return send(res, 404, { error: "Application not found" });

    if (operation === "submit") return sendAnswer(res, submit(draft));
    if (operation === "start-payment" || operation === "read-payment") {
      return sendAnswer(res, operation === "start-payment" ? startPayment(draft) : { status: 200, body: paymentWire(draft) });
    }

    if (operation === "read") return send(res, 200, toDraftWire(draft));
    if (operation === "upload") return sendAnswer(res, await addDocument(req, draft, open));
    if (operation === "list-documents") return send(res, 200, draft.documents);

    if (operation === "delete-document") {
      const held = draft.documents.find((document) => document.id === documentId);
      // A file already removed is 204 again; one never on this draft is 404.
      if (!held && !draft.removedDocumentIds.includes(documentId ?? "")) return send(res, 404, { error: "Document not found" });
      if (held) {
        draft.documents = draft.documents.filter((document) => document !== held);
        draft.removedDocumentIds.push(held.id);
      }
      res.writeHead(204);
      res.end();
      return;
    }

    if (operation === "delete") {
      // The api never deletes a draft that may hold money: one paid, or still payable.
      if (holdsPayment(draft)) return send(res, 409, { error: "The application has a payment", code: "HOLDS_PAYMENT" });
      if (draft.payment) payments.delete(draft.payment.reference);
      applications.delete(draft.id);
      res.writeHead(204);
      res.end();
      return;
    }

    const body = await readJsonBody(req);
    const revision = (body as { revision?: unknown } | null)?.revision;
    if (typeof revision !== "number" || !Number.isInteger(revision)) {
      return send(res, 400, { error: "Invalid request", fieldErrors: { revision: "revision is required" } });
    }

    const content = checkContent(body, "save", draft.answers);
    if (!content.ok) return send(res, content.status, content.body);
    if (revision !== draft.revision) return send(res, 409, { error: "The application was changed", code: "STALE_REVISION" });

    draft.answers = content.answers;
    if (content.progress) draft.progress = content.progress;
    if (content.citizenship !== undefined) draft.citizenship = content.citizenship;
    draft.revision += 1;
    draft.updatedAt = now;

    return send(res, 200, toDraftWire(draft));
  }

  /** Give the seeded applications waiting for a citizen to `owner`, as if they had made them. */
  function claimSeeded(owner: string, now: number): void {
    unclaimed.forEach((name, index) => {
      const seed = MOCK_SEED_APPLICATIONS[name];
      // Staggered a minute apart, in the order seeded, so the list's order is the seed's and not a tie broken by id.
      const at = now - (unclaimed.length - index) * 60_000;
      const isSubmitted = seed.status !== "IN_PROGRESS";
      const application: MockApplication = {
        id: randomUUID(),
        owner,
        citizenStatus: seed.status,
        submittedAt: isSubmitted ? at : null,
        answers: { ...seed.answers },
        progress: [...seed.progress],
        citizenship: null,
        revision: 1,
        reference: isSubmitted ? nextReference() : null,
        createdAt: at,
        updatedAt: at,
        expiresAt: at + DRAFT_LIFETIME_MS,
        documents: [],
        removedDocumentIds: [],
        idempotency: new Map(),
        nextStep: seed.nextStep
      };
      if (seed.payment) {
        const payment: MockPayment = { reference: `mock-${randomUUID()}`, applicationId: application.id, reads: 0, finished: seed.payment };
        payments.set(payment.reference, payment);
        application.payment = payment;
      }
      applications.set(application.id, application);
    });
    unclaimed = [];
  }

  /** Whether the api would refuse to delete it: a payment that was taken or may still be. */
  function holdsPayment(application: MockApplication): boolean {
    return application.payment !== undefined && !UNPAID_PAYMENT_STATES.includes(peekState(application.payment));
  }

  /**
   * The status the api last recorded for it, which is all the list's `deletable` and `paid` read: the list asks
   * GOV.UK Pay nothing, so a scenario's next state must not show there before a payment read has answered it.
   */
  function storedState(payment: MockPayment): WirePaymentState {
    return payment.finished ?? payment.lastRead ?? "created";
  }

  /** The dashboard's row. The api's own rules, restated: drafts continue, cases do not; money blocks a delete. */
  function toSummaryWire(application: MockApplication): WireApplicationSummary {
    const isSubmitted = application.submittedAt !== null;

    return {
      id: application.id,
      kind: kindOf(application.answers.journeytype_radios_1),
      title: titleOf(application.answers),
      status: application.citizenStatus,
      action: isSubmitted ? "NONE" : "CONTINUE",
      started_at: iso(application.createdAt),
      updated_at: isSubmitted ? null : iso(application.updatedAt),
      expires_at: isSubmitted ? null : iso(application.expiresAt),
      submitted_at: application.submittedAt === null ? null : iso(application.submittedAt),
      reference: application.reference,
      deletable: !isSubmitted && (application.payment === undefined || UNPAID_PAYMENT_STATES.includes(storedState(application.payment))),
      paid: !isSubmitted && application.payment !== undefined && storedState(application.payment) === "success",
      next_step: application.nextStep
    };
  }

  /** The failure the active scenario stages for this operation, if it stages one for it. */
  function stagedFailure(operation: CitizenOperation): CitizenFailure | null {
    const failure = MOCK_SCENARIOS[scenario].citizen;
    if (failure === null) return null;

    const staged: CitizenFailure = MOCK_CITIZEN_FAILURES[failure];
    return staged.operations.includes(operation) ? staged : null;
  }

  /**
   * Submit, only once the payment is `success`. A replay answers 200 with the same reference and creates
   * nothing, as the api's does: a reference is quoted in correspondence, so it cannot be reissued.
   */
  function submit(draft: MockApplication): MockAnswer {
    if (draft.reference) return { status: 200, body: { reference: draft.reference } };
    // The api checks the journey's fields before it asks about a payment.
    if (MOCK_SCENARIOS[scenario].submit === "reject") return { status: 400, body: MOCK_VALIDATION_ERRORS };
    // The body never says why, as the api's does not.
    if (!draft.payment || readState(draft.payment) !== "success") return { status: 402, body: { error: "We could not find a payment for this application." } };

    draft.reference = nextReference();
    draft.citizenStatus = "RECEIVED";
    draft.submittedAt = Date.now();

    return { status: 201, body: { reference: draft.reference } };
  }

  /**
   * Start a payment, or answer the one there is. Idempotent while a payment is unfinished: 200 with the same
   * `nextUrl`, nothing created. Only a payment that ended unpaid is replaced, so a refresh cannot charge twice.
   */
  function startPayment(draft: MockApplication): MockAnswer {
    if (draft.payment && !UNPAID_PAYMENT_STATES.includes(peekState(draft.payment))) return { status: 200, body: paymentWire(draft, false) };

    if (draft.payment) payments.delete(draft.payment.reference);
    const payment: MockPayment = { reference: `mock-${randomUUID()}`, applicationId: draft.id, reads: 0 };
    payments.set(payment.reference, payment);
    draft.payment = payment;

    return { status: 201, body: { amountPence: MOCK_AMOUNT_PENCE, nextUrl: payUrl(payment), state: "created" } satisfies WirePaymentResponse };
  }

  /** The payment's answer. `isRead` false for a start, which must not move a scenario's list on. */
  function paymentWire(draft: MockApplication, isRead = true): WirePaymentResponse {
    if (!draft.payment) return { amountPence: null, nextUrl: null, state: "not_started" };

    const state = isRead ? readState(draft.payment) : peekState(draft.payment);
    return { amountPence: MOCK_AMOUNT_PENCE, nextUrl: PAYABLE_PAYMENT_STATES.includes(state) ? payUrl(draft.payment) : null, state };
  }

  function payUrl(payment: MockPayment): string {
    return `${options.publicUrl ?? baseUrl(server)}/__mock/pay/${encodeURIComponent(payment.reference)}`;
  }

  /**
   * The state this read of the payment answers, from the scenario's list, remembered once it finishes.
   *
   * An unfinished payment reads the scenario every time, which is how switching scenario tells a
   * `payment-pending` payment that it went through.
   */
  function readState(payment: MockPayment): WirePaymentState {
    if (payment.finished) return payment.finished;

    const state = peekState(payment);
    payment.reads++;
    payment.lastRead = state;
    if (FINISHED_PAYMENT_STATES.includes(state)) payment.finished = state;

    return state;
  }

  function peekState(payment: MockPayment): WirePaymentState {
    if (payment.finished) return payment.finished;

    const states = MOCK_SCENARIOS[scenario].paymentStates;
    return states[Math.min(payment.reads, states.length - 1)];
  }

  /**
   * Store one file's metadata, by the api's rules in the api's order: the request's shape, a staged refusal, the
   * file itself, then a replay of its key, then the limits. `open` is the citizen's open drafts, for the
   * across-drafts limit.
   */
  async function addDocument(req: IncomingMessage, draft: MockApplication, open: MockApplication[]): Promise<MockAnswer> {
    const key = req.headers["idempotency-key"];
    const parsed = parseMultipart(await readRawBody(req), req.headers["content-type"] ?? "");
    const field = parsed?.fields.field;
    if (typeof key !== "string" || key === "" || !parsed?.file || field === undefined || !DOCUMENT_FIELDS.includes(field)) {
      return { status: 400, body: { error: "The upload is not valid" } };
    }

    if (refuseNextUpload !== null) {
      const code = refuseNextUpload;
      refuseNextUpload = null;
      return refusal(code);
    }

    const { file } = parsed;
    if (!DOCUMENT_MIME_TYPES.includes(file.mimeType)) return refusal("DOCUMENT_TYPE");
    if (file.size > MAX_DOCUMENT_BYTES) return refusal("DOCUMENT_TOO_LARGE");
    if (file.size === 0) return refusal("DOCUMENT_EMPTY");

    const digest = `${field}:${file.digest}`;
    const replay = draft.idempotency.get(key);
    if (replay) return replay.digest === digest ? { status: 200, body: replay.wire } : refusal("OPERATION_REUSED");

    const bytesOf = (application: MockApplication) => application.documents.reduce((total, document) => total + document.size_bytes, 0);
    if (draft.documents.filter((document) => document.field === field).length >= MAX_DOCUMENTS_PER_FIELD) return refusal("DOCUMENT_LIMIT_FIELD");
    if (draft.documents.length >= MAX_DOCUMENTS_PER_DRAFT || bytesOf(draft) + file.size > MAX_DRAFT_DOCUMENT_BYTES) return refusal("DOCUMENT_LIMIT_DRAFT");
    if (open.reduce((total, application) => total + bytesOf(application), 0) + file.size > MAX_CITIZEN_DOCUMENT_BYTES) return refusal("DOCUMENT_LIMIT_CITIZEN");

    const wire: WireCitizenDocument = { id: randomUUID(), field, name: file.name, mime_type: file.mimeType, size_bytes: file.size };
    draft.documents.push(wire);
    draft.idempotency.set(key, { digest, wire });

    return { status: 201, body: wire };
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
 * No card form, and no page at all: what the journey needs to exercise is leaving for a third party and
 * coming back, and the scenario decides what happened while away. So it sends the browser straight back to
 * the return path with the draft's id, as GOV.UK Pay does when the citizen finishes.
 */
function sendPayPage(res: ServerResponse, payment: MockPayment | undefined, returnUrl: string): void {
  if (!payment) {
    send(res, 404, { message: "no such payment" });
    return;
  }

  res.writeHead(303, { location: `${withoutTrailingSlash(returnUrl)}/${encodeURIComponent(payment.applicationId)}` });
  res.end();
}

function withoutTrailingSlash(value: string): string {
  return value.endsWith("/") ? value.slice(0, -1) : value;
}

function toDraftWire(application: MockApplication): WireDraft {
  return {
    id: application.id,
    answers: application.answers,
    progress: application.progress,
    citizenship: application.citizenship,
    revision: application.revision,
    created_at: iso(application.createdAt),
    updated_at: iso(application.updatedAt),
    expires_at: iso(application.expiresAt)
  };
}

/** The new name's parts joined with single spaces, or null when none is given. A minor draft is titled by the minor's new name (api plan decision 14). */
function titleOf(answers: MockAnswers): string | null {
  const fields = kindOf(answers.journeytype_radios_1) === "minor" ? MINOR_NEW_NAME_FIELDS : NEW_NAME_FIELDS;
  const parts = fields.map((field) => answers[field]).filter((part): part is string => typeof part === "string" && part.trim() !== "");

  return parts.length > 0 ? parts.map((part) => part.trim()).join(" ") : null;
}

/** Own keys only: a saved answer of `constructor` must not read a prototype member. */
function kindOf(answer: MockAnswers[string] | undefined): "adult" | "minor" | null {
  return typeof answer === "string" && Object.hasOwn(KINDS, answer) ? KINDS[answer] : null;
}

function listedAt(application: MockApplication): number {
  return application.submittedAt ?? application.updatedAt;
}

function iso(epochMs: number): string {
  return new Date(epochMs).toISOString();
}

function citizenOperation(method: string, id: string | undefined, sub: string | undefined, documentId: string | undefined): CitizenOperation | null {
  if (id === undefined) return ({ GET: "list", POST: "create" } as const)[method as "GET" | "POST"] ?? null;
  if (documentId !== undefined) return method === "DELETE" ? "delete-document" : null;
  if (sub === "/documents") return ({ GET: "list-documents", POST: "upload" } as const)[method as "GET" | "POST"] ?? null;
  if (sub === "/payment") return ({ GET: "read-payment", POST: "start-payment" } as const)[method as "GET" | "POST"] ?? null;
  if (sub === "/submit") return method === "POST" ? "submit" : null;

  return ({ GET: "read", PATCH: "save", DELETE: "delete" } as const)[method as "GET" | "PATCH" | "DELETE"] ?? null;
}

/**
 * Who a bearer belongs to: the `sub` of a JWT, or the whole token when it is not one.
 *
 * Keyed on the identity rather than the token so a citizen who signs in again, and is issued a new token,
 * finds their drafts — which is what "come back another day" depends on. Nothing is verified: this is a
 * mock, and it accepts any bearer so it works with whatever IDAM issued locally.
 */
function ownerOf(authorization: string | undefined): string | null {
  const token = authorization?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return null;

  try {
    const claims = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as { sub?: unknown; uid?: unknown };
    const subject = claims.sub ?? claims.uid;
    if (typeof subject === "string" && subject) return subject;
  } catch {
    // Not a JWT.
  }

  return token;
}

/**
 * The api's rules for what a save may carry, restated from its source because the published spec omits
 * them: field names, value shapes, no NUL, 64 KiB of answers, 200 progress names of at most 128 characters.
 * `current` is what a save merges into, so the size limit applies to the answers that would be stored.
 */
function checkContent(body: unknown, mode: "create" | "save", current: MockAnswers = {}): ContentCheck {
  const refuse = (fieldErrors: Record<string, string>): ContentCheck => ({ ok: false, status: 400, body: { error: "Invalid request", fieldErrors } });
  if (typeof body !== "object" || body === null || Array.isArray(body)) return refuse({ body: "a JSON object is required" });

  const { answers, progress, citizenship } = body as { answers?: unknown; progress?: unknown; citizenship?: unknown };
  const merged: MockAnswers = { ...current };
  const fieldErrors: Record<string, string> = {};

  if (answers !== undefined) {
    if (typeof answers !== "object" || answers === null || Array.isArray(answers)) return refuse({ answers: "answers must be an object" });

    for (const [name, value] of Object.entries(answers)) {
      if (!FIELD_NAME_PATTERN.test(name)) fieldErrors[name] = "field names are 1 to 64 characters of a-z, 0-9 and _";
      else if (value === null && mode === "save") delete merged[name];
      else if (isAnswerValue(value)) merged[name] = value;
      else fieldErrors[name] = "a value is text, a list of text or a map of text, with no NUL";
    }
  }

  if (progress !== undefined) {
    const valid =
      Array.isArray(progress) &&
      progress.length <= MAX_PROGRESS_NAMES &&
      progress.every((name) => typeof name === "string" && name.length <= MAX_PROGRESS_NAME_LENGTH);
    if (!valid) fieldErrors.progress = `at most ${MAX_PROGRESS_NAMES} names of at most ${MAX_PROGRESS_NAME_LENGTH} characters`;
  }

  const citizenshipCheck =
    citizenship === undefined || citizenship === null ? { success: true as const, data: citizenship } : WIRE_SCHEMAS.Citizenship.safeParse(citizenship);
  if (!citizenshipCheck.success) fieldErrors.citizenship = "citizenship is not valid";

  if (Object.keys(fieldErrors).length > 0) return refuse(fieldErrors);
  if (Buffer.byteLength(JSON.stringify(merged)) > MAX_ANSWERS_BYTES) return { ok: false, status: 413, body: { error: "The answers are too large" } };

  return {
    ok: true,
    answers: merged,
    progress: progress as string[] | undefined,
    citizenship: citizenshipCheck.success ? (citizenshipCheck.data as WireCitizenship | null | undefined) : undefined
  };
}

function isAnswerValue(value: unknown): value is MockAnswers[string] {
  const clean = (text: unknown): text is string => typeof text === "string" && !text.includes("\u0000");
  if (clean(value)) return true;
  if (Array.isArray(value)) return value.every(clean);

  return typeof value === "object" && value !== null && Object.values(value).every(clean);
}

/** The api's refusal of a file: its status for the code, and its `{error, code}` body. */
function refusal(code: WireDocumentErrorCode): MockAnswer {
  return { status: MOCK_UPLOAD_REFUSALS[code], body: { error: "The file was not accepted", code } };
}

function sendAnswer(res: ServerResponse, answer: MockAnswer): void {
  send(res, answer.status, answer.body);
}

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, { "content-type": "application/json", ...headers });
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
 * Pull the text parts and the first file part out of a multipart body.
 *
 * Enough of RFC 7578 to read a field, a filename, a content type and the file's bytes, which are counted and hashed
 * and go no further. Parsed as latin1 so string length equals byte length — decoding a JPEG as UTF-8 would report a
 * size that is neither the file's nor reproducible.
 */
function parseMultipart(body: Buffer, contentType: string): ParsedMultipart | null {
  const boundary = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/);
  if (!boundary) return null;

  const fields: Record<string, string> = {};
  let file: ParsedFile | undefined;
  for (const part of body.toString("latin1").split(`--${boundary[1] ?? boundary[2]}`)) {
    const separator = part.indexOf("\r\n\r\n");
    if (separator === -1) continue;

    const headers = part.slice(0, separator);
    // The part's payload ends with the CRLF that precedes the next boundary delimiter.
    const content = Buffer.from(part.slice(separator + 4).replace(/\r\n$/, ""), "latin1");
    const filename = headers.match(/filename="([^"]*)"/);
    const name = headers.match(/name="([^"]*)"/);

    if (filename && !file) {
      const mimeType = headers.match(/content-type:\s*([^\r\n]+)/i);
      file = {
        name: filename[1],
        mimeType: mimeType?.[1].trim() ?? "application/octet-stream",
        size: content.length,
        digest: createHash("sha256").update(content).digest("hex")
      };
    } else if (!filename && name) {
      fields[name[1]] = content.toString("utf8");
    }
  }

  return { fields, file };
}

export interface MockApiOptions {
  scenario?: MockScenario;
  /**
   * Base URL to build `nextUrl` from. Needed when the mock is behind a different hostname from the
   * one it bound to; in-process tests can leave it unset.
   */
  publicUrl?: string;
  /** Where the stand-in card page sends the browser, before `/{draftId}`. `http://localhost:3000/payment-return` by default. */
  returnUrl?: string;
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

type MockAnswers = Record<string, string | string[] | Record<string, string>>;

type ContentCheck =
  | { ok: true; answers: MockAnswers; progress: string[] | undefined; citizenship: WireCitizenship | null | undefined }
  | { ok: false; status: 400 | 413; body: { error: string; fieldErrors?: Record<string, string> } };

interface MockApplication {
  id: string;
  /** The bearer's identity. Absent never: every application is made through a citizen operation. */
  owner: string;
  /** What the api would tell the citizen. `IN_PROGRESS` until submitted. */
  citizenStatus: ApplicationStatus;
  /** Epoch ms, or null while a draft. */
  submittedAt: number | null;
  answers: MockAnswers;
  progress: string[];
  revision: number;
  citizenship: WireCitizenship | null;
  reference: string | null;
  /** Epoch ms. */
  createdAt: number;
  updatedAt: number;
  expiresAt: number;
  /** The current payment; a new start replaces one that ended unpaid. */
  payment?: MockPayment;
  /** The files on it, oldest first: metadata only. */
  documents: WireCitizenDocument[];
  /** Files removed from it, so removing one again is 204, not 404. */
  removedDocumentIds: string[];
  /** Each `Idempotency-Key` it has stored a file under, and which file, so a replay answers the same body. */
  idempotency: Map<string, { digest: string; wire: WireCitizenDocument }>;
  /** What the api would say about the step it waits for; null for a draft and for one the journey submitted. */
  nextStep: WireCitizenNextStep | null;
}

interface MockAnswer {
  status: number;
  body: unknown;
}

interface MockPayment {
  reference: string;
  applicationId: string;
  /** How many times its state has been read, which is how `payment-success` becomes started-then-paid. */
  reads: number;
  /**
   * The state it FINISHED in, once it reached one. Recorded rather than re-derived from the scenario,
   * because a finished payment does not change its answer: GOV.UK Pay's failed payment does not become
   * successful, and re-deriving would let a scenario switch rewrite an attempt that had already failed.
   */
  finished?: WirePaymentState;
  /** The state its last read answered: what the api would have stored, and so what the dashboard list shows. */
  lastRead?: WirePaymentState;
}

interface ParsedMultipart {
  fields: Record<string, string>;
  file: ParsedFile | undefined;
}

interface ParsedFile {
  name: string;
  mimeType: string;
  size: number;
  /** The bytes' sha256, so a replay can be told from another file under the same key. */
  digest: string;
}
