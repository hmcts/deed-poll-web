/**
 * Nest exception filter for multer's rejections.
 *
 * Why a Nest filter and NOT Express error middleware — the opposite of `csrf-error.handler.ts`,
 * which had to be Express middleware for the mirror-image reason:
 *
 *   - `doubleCsrfProtection` runs as `app.use()` middleware and throws BEFORE Nest routing, so
 *     Nest's exception layer never sees it. It needs Express error middleware.
 *   - multer's `.any()` also runs as `app.use()` middleware, but its error surfaces while the
 *     request is IN a Nest route handler, so Nest's ExceptionsHandler catches it first and
 *     turns it into a 500. Express error middleware mounted afterwards is never reached.
 *
 * Verified from the log: `[Nest] ERROR [ExceptionsHandler] MulterError: File too large`. The
 * `[ExceptionsHandler]` prefix is the tell — Nest owns the error, so Nest must handle it.
 *
 * Without this, selecting an 8MB scan returned a raw HTTP 500. That is an ordinary mistake on a
 * service that asks for photographs of documents, so it must be an ordinary form error.
 *
 * The `limits` on multer are kept deliberately: they are a defence as much as a validation.
 * Removing them so `checkUploads()` could produce the message would mean buffering an
 * arbitrarily large body into memory before anything checks it — a denial-of-service vector on
 * a public form.
 */
import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
} from '@nestjs/common';
import { Request, Response } from 'express';

import { MAX_FILE_BYTES, MAX_FILES } from './journey/upload-rules';
import { pageForSlug } from './journey/page-registry';

interface MulterLikeError {
  name?: string;
  code?: string;
  message?: string;
}

function mb(bytes: number): string {
  return `${Math.round(bytes / 1024 / 1024)}MB`;
}

/** A citizen-facing message for each multer failure mode. */
function messageFor(code: string | undefined): string {
  switch (code) {
    case 'LIMIT_FILE_SIZE':
      return `Each file must be smaller than ${mb(MAX_FILE_BYTES)}.`;
    case 'LIMIT_FILE_COUNT':
      return `You can upload a maximum of ${MAX_FILES} files.`;
    case 'LIMIT_UNEXPECTED_FILE':
      return 'Select a file to upload using the button on this page.';
    default:
      // Deliberately vague: the remaining codes describe malformed requests rather than
      // anything the applicant did, so naming them would confuse rather than help.
      return 'There was a problem with the file you selected. Try again.';
  }
}

@Catch()
export class UploadErrorFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();

    const err = exception as MulterLikeError;
    const isMulter = err?.name === 'MulterError';

    // Anything that is not a multer error keeps Nest's normal handling, so this cannot mask an
    // unrelated fault. @Catch() with no argument catches everything, hence the early exit.
    if (!isMulter || res.headersSent) {
      throw exception;
    }

    const slug = req.path.replace(/^\//, '');
    const page = pageForSlug(`/${slug}`);
    if (!page) throw exception;

    const uploadField = page.fields.find((f) => f.type === 'multiupload');
    const fieldName = uploadField?.name ?? '';
    const text = messageFor(err.code);
    // Files accepted on earlier requests survive: the rejected one must not discard them.
    const held = req.session?.journey?.uploads?.[fieldName] ?? [];

    res.status(200).render(page.template ?? 'form-page', {
      pageTitle: page.title,
      backLink: page.backLink,
      page,
      values: {},
      multiValues: {},
      parts: {},
      addressParts: [],
      addressAutocomplete: {},
      uploads: { [fieldName]: held },
      remainingUploadSlots: { [fieldName]: Math.max(0, MAX_FILES - held.length) },
      answerGroups: [],
      journeyComplete: false,
      nextUnansweredPage: null,
      errors: [{ text, href: `#${fieldName || 'main-content'}` }],
      fieldErrors: fieldName ? { [fieldName]: text } : {},
      cspNonce: (req as Request & { cspNonce?: string }).cspNonce ?? '',
      csrfToken: (res.locals?.['csrfToken'] as string) ?? '',
    });
  }
}
