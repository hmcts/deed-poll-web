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
    limits: { fileSize: MAX_UPLOAD_BYTES + 1, files: 1 }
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

function rejectionFor(error: unknown): UploadRejection | undefined {
  if (!(error instanceof multer.MulterError)) return undefined;
  return error.code === "LIMIT_FILE_COUNT" ? "too-many-files" : "too-large";
}

declare global {
  namespace Express {
    interface Request {
      /** Why this request's file could not be read at all. Set only for a refused multipart body. */
      uploadRejection?: UploadRejection;
    }
  }
}
