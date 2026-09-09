/**
 * Exercised over real HTTP with real multipart bodies, not against a mocked multer.
 *
 * The whole reason this middleware exists is the ORDER in which a multipart body becomes readable — a
 * mocked parser would assert that the mock was called and would prove nothing about whether the next
 * middleware can see the token.
 */
import type { AddressInfo } from "node:net";
import { MAX_UPLOAD_BYTES } from "@hmcts/deed-poll-journey";
import express from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseMultipart } from "./parse-multipart.js";

let baseUrl: string;
let close: () => Promise<void>;

beforeAll(async () => {
  const app = express();
  app.use(express.urlencoded({ extended: true }));
  app.use(parseMultipart());

  // Stands in for everything mounted after the parser — the CSRF gate reads `req.body`, the upload page
  // reads `req.files` and `req.uploadRejection`.
  app.post("/", (req, res) => {
    const files = Array.isArray(req.files) ? req.files : [];
    res.json({
      body: req.body,
      files: files.map((file) => ({ fieldname: file.fieldname, originalname: file.originalname, size: file.size })),
      rejection: req.uploadRejection ?? null
    });
  });

  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://localhost:${(server.address() as AddressInfo).port}`;
  close = () => new Promise((resolve) => server.close(() => resolve()));
});

afterAll(() => close());

describe("parseMultipart", () => {
  it("should make the token readable to whatever runs next, alongside the file", async () => {
    const form = new FormData();
    form.set("_csrf", "the-token");
    form.set("answers[ajuploadsupporting_multiupload_1]", new File(["a pdf"], "certificate.pdf", { type: "application/pdf" }));

    const result = await post(form);

    expect(result.body._csrf).toBe("the-token");
    expect(result.files).toEqual([{ fieldname: "answers[ajuploadsupporting_multiupload_1]", originalname: "certificate.pdf", size: 5 }]);
    expect(result.rejection).toBeNull();
  });

  it("should leave an ordinary form post alone", async () => {
    const result = await post(new URLSearchParams({ _csrf: "the-token", intent: "upload" }));

    expect(result.body).toEqual({ _csrf: "the-token", intent: "upload" });
    expect(result.files).toEqual([]);
  });

  it("should report an oversized file as a rejection rather than an error, and keep nothing", async () => {
    const form = new FormData();
    form.set("_csrf", "the-token");
    form.set("answers[ajuploadsupporting_multiupload_1]", new File([new Uint8Array(MAX_UPLOAD_BYTES + 2)], "huge.pdf", { type: "application/pdf" }));

    const result = await post(form);

    // A 200 with a rejection, not a 500: the applicant mistyped nothing, they photographed a document.
    expect(result.rejection).toBe("too-large");
    expect(result.files).toEqual([]);
  });

  it("should accept a file exactly at the documented limit", async () => {
    const form = new FormData();
    form.set("answers[ajuploadsupporting_multiupload_1]", new File([new Uint8Array(MAX_UPLOAD_BYTES)], "at-the-limit.pdf", { type: "application/pdf" }));

    const result = await post(form);

    expect(result.rejection).toBeNull();
    expect(result.files[0]?.size).toBe(MAX_UPLOAD_BYTES);
  });

  it("should report a request offering more than one file at a time", async () => {
    const form = new FormData();
    form.append("answers[ajuploadsupporting_multiupload_1]", new File(["one"], "one.pdf", { type: "application/pdf" }));
    form.append("answers[ajuploadsupporting_multiupload_1]", new File(["two"], "two.pdf", { type: "application/pdf" }));

    const result = await post(form);

    expect(result.rejection).toBe("too-many-files");
  });

  it("should refuse a body carrying more text parts than any page posts, rather than buffering them all", async () => {
    // Unbounded, this is a one-request denial of service on EVERY path: the parser runs before the CSRF
    // gate, so no session and no token is needed, and multer keeps every part in `req.body` in memory.
    const form = new FormData();
    for (let field = 0; field < 40; field++) form.set(`field-${field}`, "x");

    const result = await post(form);

    expect(result.rejection).toBe("unreadable");
  });

  it("should refuse a single text part larger than any answer this service asks for", async () => {
    const form = new FormData();
    form.set("_csrf", "x".repeat(64 * 1024));

    const result = await post(form);

    expect(result.rejection).toBe("unreadable");
  });

  it("should report a body that stopped mid-part, rather than passing it on as no file at all", async () => {
    // Busboy's own error, not a `MulterError` — the case that used to reach the page with neither a file
    // nor a reason, so it told the applicant to "Select a file to upload" when their upload had failed.
    const body = '--boundary\r\nContent-Disposition: form-data; name="_csrf"\r\n\r\nthe-token\r\n';
    const response = await fetch(baseUrl, {
      method: "POST",
      headers: { "content-type": "multipart/form-data; boundary=boundary" },
      body
    });
    const result = (await response.json()) as ParsedRequest;

    expect(result.rejection).toBe("unreadable");
  });

  it("should not report a body it could not read for some other reason as a size problem", async () => {
    // A part with no name at all, which multer refuses with `MISSING_FIELD_NAME`. Reported as
    // `too-large`, this sent the applicant off to shrink a file whose size was never the problem.
    const body = ["--boundary\r\nContent-Disposition: form-data\r\n\r\nvalue\r\n", "--boundary--\r\n"].join("");
    const response = await fetch(baseUrl, {
      method: "POST",
      headers: { "content-type": "multipart/form-data; boundary=boundary" },
      body
    });
    const result = (await response.json()) as ParsedRequest;

    expect(result.rejection).toBe("unreadable");
  });
});

async function post(body: FormData | URLSearchParams): Promise<ParsedRequest> {
  const response = await fetch(baseUrl, { method: "POST", body });
  expect(response.status).toBe(200);
  return (await response.json()) as ParsedRequest;
}

interface ParsedRequest {
  body: Record<string, string>;
  files: { fieldname: string; originalname: string; size: number }[];
  rejection: string | null;
}
