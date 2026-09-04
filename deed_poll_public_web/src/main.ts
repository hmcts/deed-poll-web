import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ValidationPipe } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { json, urlencoded } from 'express';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import session from 'express-session';
import cookieParser from 'cookie-parser';
import { doubleCsrf } from 'csrf-csrf';
import multer from 'multer';

import { AppModule } from './app.module';
import { csrfErrorHandler } from './csrf-error.handler';
import { UploadErrorFilter } from './upload-error.filter';
import { MAX_FILE_BYTES, MAX_FILES } from './journey/upload-rules';
import { setupNunjucks, setupStaticAssets } from './nunjucks.setup';

/**
 * Session idle timeout, matching the captured service's 24 minutes
 * (data-minutes-idle-timeout="24" on its timeout-warning modal).
 */
const SESSION_IDLE_MS = 24 * 60 * 1000;

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // ---- Security headers -------------------------------------------------------------
  // A per-request nonce lets the GOV.UK Frontend module script run without
  // 'unsafe-inline'. The nonce is generated before helmet so the CSP can reference it.
  app.use((req: Request, res: Response, next: NextFunction) => {
    (req as Request & { cspNonce?: string }).cspNonce = randomBytes(16).toString('base64');
    next();
  });

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: [
            "'self'",
            (req) => `'nonce-${(req as Request & { cspNonce?: string }).cspNonce}'`,
          ],
          styleSrc: ["'self'"],
          imgSrc: ["'self'", 'data:'],
          fontSrc: ["'self'"],
          // No third-party analytics: the captured service loads Google Tag Manager, which
          // would require relaxing this. Deliberately omitted — see BUILD-PLAN.md phase 6.
          connectSrc: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          upgradeInsecureRequests: process.env.NODE_ENV === 'production' ? [] : null,
        },
      },
      // GOV.UK services are same-origin only; no cross-origin embedding needed.
      crossOriginEmbedderPolicy: false,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    }),
  );

  // ---- Static assets, BEFORE the session ---------------------------------------------
  // Must precede session middleware. Mounted after it, every request for a CSS/JS/font file
  // created a session record in the default MemoryStore, which has no reaper — an
  // unauthenticated memory-exhaustion vector (~28KB retained per anonymous request).
  // Found in adversarial review of Phase 0.
  setupStaticAssets(app);

  // Trust the first proxy hop so req.ip is the client, not the load balancer. Without this
  // the throttler keys every request behind Azure to the same address, making its per-IP
  // limit meaningless.
  app.set('trust proxy', 1);

  // Body parsing must be mounted explicitly and BEFORE the CSRF middleware.
  //
  // Nest registers its own parser during create(), but middleware added later via app.use()
  // still executes ahead of it in the Express stack. That left req.body undefined when
  // doubleCsrfProtection tried to read the `_csrf` field, so every POST was rejected with
  // "invalid csrf token" — including legitimate ones. The cookie was arriving correctly the
  // whole time; only the form value was missing.
  app.use(urlencoded({ extended: true }));
  app.use(json());

  // Multipart, for the four upload pages. MUST also run before the CSRF middleware: the token
  // arrives as a form FIELD inside the multipart body, so without a multipart parser
  // req.body._csrf is undefined and every file upload 403s. Verified before this was added.
  //
  // memoryStorage, not disk: Phase 2 stores only metadata in the session, so a rejected or
  // abandoned file leaves nothing behind. `limits` is a second line of defence — checkUploads()
  // is the authority, but multer refusing early means an oversized body is never fully buffered.
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: MAX_FILE_BYTES,
      // Deliberately ABOVE MAX_FILES. multer aborts the whole request on its limit, before
      // checkUploads() runs — so setting it to exactly 10 meant an applicant selecting 11 scans
      // lost all 11 and had to reselect, contradicting the partial-acceptance design one layer
      // up. Found in adversarial review of Phase 2. The limit remains a DoS bound; the
      // per-file cap is enforced by checkUploads(), which keeps the first 10 and names the rest.
      files: MAX_FILES * 2,
    },
  });
  app.use(upload.any());

  app.use(cookieParser());

  // ---- Session ----------------------------------------------------------------------
  const secret = process.env.SESSION_SECRET;
  if (!secret && process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_SECRET must be set in production');
  }
  app.use(
    session({
      secret: secret ?? 'dev-only-insecure-secret',
      name: 'deedpoll.sid',
      resave: false,
      // MUST be true. The CSRF token is bound to the session id, so the id has to be stable
      // from the GET that renders the form to the POST that submits it. With
      // saveUninitialized:false a GET storing nothing creates no session and sends no
      // cookie, so the POST arrives with a DIFFERENT id and every legitimate submission is
      // rejected with 403 — verified by curl before this was fixed.
      //
      // The cost is a session record per visitor, which is acceptable: the applicant is
      // about to fill in a 15-page form, and the record holds only an id until they answer.
      saveUninitialized: true,
      rolling: true, // each request refreshes the idle window
      cookie: {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax', // 'strict' would break arriving from the GOV.UK guidance page
        maxAge: SESSION_IDLE_MS,
      },
    }),
  );

  // Journey state is server-side only; nothing personal is placed in a URL or a cookie
  // beyond the opaque session id.
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));

  setupNunjucks(app);

  // ---- CSRF ---------------------------------------------------------------------------
  // Double-submit cookie pattern, bound to the session id so a token cannot be replayed
  // across sessions. This MUST be mounted after session (it reads the session id) and
  // before the routes.
  //
  // Previously form-page.njk rendered a `_csrf` hidden input while nothing validated it —
  // a decoy that looked like protection and provided none. Caught in adversarial review of
  // Phase 0 by POSTing with no token and getting a 302.
  const { doubleCsrfProtection, generateCsrfToken } = doubleCsrf({
    getSecret: () => secret ?? 'dev-only-insecure-secret',
    getSessionIdentifier: (req: Request) => req.sessionID ?? '',
    cookieName:
      process.env.NODE_ENV === 'production'
        ? '__Host-deedpoll.csrf'
        : 'deedpoll.csrf',
    cookieOptions: {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
    },
    // The form posts the token as `_csrf`, matching the hidden input in form-page.njk.
    getCsrfTokenFromRequest: (req: Request) =>
      (req.body as Record<string, unknown> | undefined)?.['_csrf'] as string,
  });

  // Nonce for the CSP, needed by every template.
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.locals['cspNonce'] = (req as Request & { cspNonce?: string }).cspNonce;
    next();
  });

  // Validate BEFORE issuing a new token.
  //
  // Ordering matters and is easy to get wrong: generateCsrfToken() rewrites the CSRF cookie.
  // Running it ahead of validation meant a POST had its cookie replaced before
  // doubleCsrfProtection compared cookie against form value, so every legitimate submission
  // failed with "invalid csrf token" while forged ones also failed — protection that looked
  // correct from the outside and rejected real users. Verified by a supertest agent holding
  // cookies like a browser.
  app.use(doubleCsrfProtection);

  // Issue a token for the NEXT request's form. Deliberately not wrapped in try/catch: if
  // generation fails that is a misconfiguration and must surface as a 500, not as a form
  // with an empty token that silently cannot be submitted.
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.locals['csrfToken'] = generateCsrfToken(req, res);
    next();
  });

  // A CSRF failure is, in practice, the designed 24-minute timeout firing. Render a GOV.UK
  // page rather than the framework's raw JSON 403.
  //
  // This is Express error middleware, NOT a Nest exception filter: doubleCsrfProtection
  // throws before Nest's routing layer, and its error is an http-errors ForbiddenError, not
  // a Nest ForbiddenException — so @Catch(ForbiddenException) never fires. Must be mounted
  // AFTER the CSRF middleware.
  app.use(csrfErrorHandler());

  // multer's errors reach Nest's exception layer (unlike CSRF's, which throw before routing),
  // so they need a Nest FILTER rather than Express error middleware. See the file's docstring —
  // the two handlers are deliberately different shapes for opposite reasons.
  app.useGlobalFilters(new UploadErrorFilter());

  const port = Number(process.env.PORT ?? 4000);
  await app.listen(port);
  // eslint-disable-next-line no-console
  console.log(`deed_poll_public_web listening on http://localhost:${port}`);
}

void bootstrap();
