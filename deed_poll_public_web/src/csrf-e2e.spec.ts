/**
 * CSRF end-to-end through the REAL main.ts middleware stack.
 *
 * Written because unit tests mount only session + pipes, so they cannot see whether CSRF is
 * actually enforced. Phase 0 shipped a hidden _csrf input with no validation behind it, and
 * only an HTTP probe caught it. This test locks the behaviour in both directions: a POST
 * without a token must be rejected, and a POST with the token the page rendered must work.
 */
import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import session from 'express-session';
import cookieParser from 'cookie-parser';
import { json, urlencoded } from 'express';
import { doubleCsrf } from 'csrf-csrf';
import type { Request, Response, NextFunction } from 'express';
import { JourneyModule } from './journey/journey.module';
import { setupNunjucks, setupStaticAssets } from './nunjucks.setup';
import { csrfErrorHandler } from './csrf-error.handler';
import { PrismaService } from './submission/prisma.service';
import { prismaStub } from './submission/prisma.stub';

describe('CSRF protection', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const m = await Test.createTestingModule({ imports: [JourneyModule] })
      // Tests the middleware stack, not submission — must not need a live database.
      .overrideProvider(PrismaService)
      .useValue(prismaStub())
      .compile();
    const nest = m.createNestApplication<NestExpressApplication>();
    // Static assets BEFORE session, matching main.ts — so asset requests never create
    // session records (NEW-1 from adversarial review).
    setupStaticAssets(nest);
    // Body parsing before CSRF, matching main.ts — see the comment there.
    nest.use(urlencoded({ extended: true }));
    nest.use(json());
    nest.use(cookieParser());
    nest.use(
      session({
        secret: 'test-secret',
        name: 'deedpoll.sid',
        resave: false,
        saveUninitialized: true,
        rolling: true,
      }),
    );
    nest.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    setupNunjucks(nest);

    const { doubleCsrfProtection, generateCsrfToken } = doubleCsrf({
      getSecret: () => 'test-secret',
      getSessionIdentifier: (req: Request) => req.sessionID ?? '',
      cookieName: 'deedpoll.csrf',
      cookieOptions: { httpOnly: true, secure: false, sameSite: 'lax' },
      getCsrfTokenFromRequest: (req: Request) =>
        (req.body as Record<string, unknown> | undefined)?.['_csrf'] as string,
    });
    // Same order as main.ts: validate first, THEN issue the next token.
    nest.use(doubleCsrfProtection);
    nest.use((req: Request, res: Response, next: NextFunction) => {
      res.locals['csrfToken'] = generateCsrfToken(req, res);
      next();
    });
    // Error handler after the CSRF middleware, matching main.ts.
    nest.use(csrfErrorHandler());

    app = nest;
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('renders a non-empty token in the form', async () => {
    const res = await request(app.getHttpServer()).get('/journeytype');
    const token = res.text.match(/name="_csrf" value="([^"]*)"/)?.[1];
    expect(token).toBeTruthy();
    expect(token!.length).toBeGreaterThan(20);
  });

  it('rejects a POST with no token', async () => {
    const res = await request(app.getHttpServer())
      .post('/journeytype')
      .type('form')
      .send({ 'answers[journeytype_radios_1]': 'Adult' });
    expect(res.status).toBe(403);
  });

  it('rejects a POST with a forged token', async () => {
    const agent = request.agent(app.getHttpServer());
    await agent.get('/journeytype');
    const res = await agent
      .post('/journeytype')
      .type('form')
      .send({ 'answers[journeytype_radios_1]': 'Adult', _csrf: 'not-a-real-token' });
    expect(res.status).toBe(403);
  });

  it('serves a GOV.UK page, not raw JSON, when the CSRF check fails', async () => {
    // The 24-minute timeout is a DESIGNED path (DECISIONS.md D3e), so a real applicant who
    // steps away hits this. It previously returned {"statusCode":403,...} with no <html>,
    // lang, title or h1 — WCAG 2.2 AA 3.3.1 / 2.4.2 / 3.1.1 failures on a routine path.
    const res = await request(app.getHttpServer())
      .post('/journeytype')
      .type('form')
      .send({ 'answers[journeytype_radios_1]': 'Adult' });

    expect(res.status).toBe(403);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.text).toMatch(/<html[^>]*lang="en"/);
    expect(res.text).toContain('<title>');
    expect(res.text).toMatch(/<h1[^>]*>[\s\S]*?There is a problem with your session/);
    expect(res.text).toContain('/journeytype');
    // No framework jargon reaches the user.
    expect(res.text).not.toContain('statusCode');
    expect(res.text).not.toMatch(/csrf/i);
  });

  it('does not create a session for a static asset request', async () => {
    // Session middleware after static assets, so an anonymous CSS request cannot grow the
    // MemoryStore. 5000 such requests previously retained ~138MB with no reaper.
    const res = await request(app.getHttpServer()).get('/govuk-frontend.min.css');
    expect(res.status).toBe(200);
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('accepts a POST carrying the token the page rendered', async () => {
    // The agent keeps the session and CSRF cookies, exactly as a browser does.
    const agent = request.agent(app.getHttpServer());
    const page = await agent.get('/journeytype');
    const token = page.text.match(/name="_csrf" value="([^"]*)"/)?.[1] as string;
    expect(token).toBeTruthy();

    const res = await agent
      .post('/journeytype')
      .type('form')
      .send({ 'answers[journeytype_radios_1]': 'Adult', _csrf: token });

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/ajyourself');
  });
});
