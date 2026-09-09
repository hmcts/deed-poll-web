/**
 * Multipart body parsing, mounted globally so that it happens BEFORE the CSRF check.
 *
 * The upload page is the only page that posts `multipart/form-data`, and it used to parse the body
 * itself. That cannot work alongside a CSRF gate: the token arrives as a field of the multipart body,
 * so a gate that runs before the page sees an empty `req.body` and refuses the request, and a gate that
 * runs after it is a gate the page can forget to call. Parsing here makes "the body is parsed" true for
 * every request by the time anything decides whether to trust it.
 *
 * Nothing is written to disk and nothing is kept: files are held in memory for the length of the
 * request so the page can validate them, and this app has no store to put them in (plan 01 decision 1).
 */
import { MAX_UPLOAD_BYTES, type UploadRejection } from "@hmcts/deed-poll-journey";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import multer from "multer";

/**
 * Caps on the NON-FILE parts, which are what a body arriving here is otherwise unbounded by.
 *
 * Multer keeps every text part in `req.body` in memory, and busboy's defaults for the parts it will
 * accept are `fields: Infinity`, `parts: Infinity` and `fieldSize: 1MB`. This middleware is mounted for
 * every request and runs BEFORE the CSRF gate, so without these an anonymous request to any path — one
 * request, so the rate limiter does not bound it — could stream 1MB text parts until the pod ran out of
 * heap, and take every other session on that pod with it. `express.urlencoded` needs no equivalent: it
 * is bounded by its own 100kb default, which is the contrast the note above relies on.
 *
 * The numbers are headroom, not a fit. The one page that posts multipart sends three parts — `_csrf`,
 * one of `intent`/`remove`, and the file — none of them long.
 */
const MAX_FIELDS = 24;
const MAX_FIELD_BYTES = 32 * 1024;

/**
 * The deepest name the service posts is `answers[field][part]` — two levels of brackets.
 *
 * Multer's `fieldArrayIndexLimit` is deliberately not set alongside this: a name like
 * `answers[400000000]` is stored by `append-field` in a dictionary-mode array, so it costs the same as
 * any other key and buys nothing here. It is also absent from `@types/multer` 2.2.0, the newest there is.
 */
const MAX_FIELD_NESTING = 2;

export function parseMultipart(): RequestHandler {
  /**
   * The size cap is one byte above the documented limit, so a file AT the limit reaches the page's own
   * `checkUpload` and is accepted, while the first byte over trips multer and is reported as an ordinary
   * form error. No cap at all would buffer whatever was sent; a cap exactly at the limit would reject a
   * legitimate 7,340,032-byte file.
   *
   * `.any()` rather than `.single()`: a request naming its file part something unexpected then yields no
   * file rather than a `LIMIT_UNEXPECTED_FILE` error, which would surface as a 500.
   */
  const parser = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: MAX_UPLOAD_BYTES + 1,
      files: 1,
      fields: MAX_FIELDS,
      // One more than the fields plus the file, so a legitimate body is never refused for its part count.
      parts: MAX_FIELDS + 2,
      fieldSize: MAX_FIELD_BYTES,
      fieldNestingDepth: MAX_FIELD_NESTING
    }
  }).any();

  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.is("multipart/form-data")) {
      next();
      return;
    }

    parser(req, res, (error: unknown) => {
      // Never passed on as an error. Multer's size limit is a stream abort, so an oversized file arrives
      // here rather than at the page — and left as an error it becomes a 500, which is a server error
      // page for an ordinary mistake on a service that asks people to photograph documents. The page
      // renders it as a form error instead.
      req.uploadRejection = rejectionFor(error);
      next();
    });
  };
}

/**
 * Multer's error code as a rejection the page can render.
 *
 * Mapped code by code rather than defaulting to `too-large`. `LIMIT_FIELD_VALUE`, `LIMIT_PART_COUNT`,
 * `MISSING_FIELD_NAME` and `INVALID_FIELD_NAME` are all reachable, and reporting any of them as "the file
 * must be smaller than 7MB" sends the applicant away to shrink a file whose size was never the problem.
 *
 * Anything that is NOT a `MulterError` is still a refusal. Multer passes busboy's own stream errors
 * through unchanged — a truncated body, a malformed part header, a connection dropped mid-upload — and
 * treating those as "no error" left the page with neither a file nor a reason: it told the applicant to
 * "Select a file to upload" when in fact their upload had failed, or 403'd them on a `_csrf` field that
 * never finished arriving.
 */
function rejectionFor(error: unknown): UploadRejection | undefined {
  if (!error) return undefined;
  if (!(error instanceof multer.MulterError)) return "unreadable";

  switch (error.code) {
    case "LIMIT_FILE_SIZE":
      return "too-large";
    case "LIMIT_FILE_COUNT":
    case "LIMIT_UNEXPECTED_FILE":
      return "too-many-files";
    default:
      return "unreadable";
  }
}

declare global {
  namespace Express {
    interface Request {
      /** Why this request's file could not be read at all. Set only for a refused multipart body. */
      uploadRejection?: UploadRejection;
    }
  }
}
