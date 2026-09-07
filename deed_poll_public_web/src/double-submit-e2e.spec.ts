/**
 * One double-click on Submit must create ONE case.
 *
 * Through the REAL main.ts middleware stack, because that is where the defect lived and where
 * the thing that hid it lived too. Reproduced in adversarial review of Phase 3 (NEW-1): both
 * concurrent POSTs returned 302 and the database held KBDP2026-00016 and KBDP2026-00017 for one
 * applicant.
 *
 * The test that MUST be concurrent, and why. Sending the two POSTs sequentially gives a 403,
 * because the CSRF token rotates on every response — which looks like protection and is not. It
 * only serialises the requests; it says nothing about two arriving at once, which is exactly what
 * a browser sends on a double-click, both carrying the one token the page rendered. A sequential
 * version of this test passes against the BROKEN code, so it would have guarded nothing.
 *
 * SubmissionService is stubbed rather than hitting Postgres: what is under test is how many times
 * the write is ATTEMPTED, which a counter answers exactly and a database only indirectly. The
 * stub also holds the first call open until released, so the race is deterministic rather than a
 * matter of which promise happens to settle first.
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
import { SubmissionService } from './submission/submission.service';
import { JourneyState } from './journey/journey-session';

/** A complete adult own-name journey — every page on the route answered. */
const COMPLETE: JourneyState = {
  answers: {
    journeytype_radios_1: 'Adult',
    ajyourself_radios_1: 'Yes, I am changing my own name',
    ajnewname_text_1: 'Alexandra',
    ajnewname_text_3: 'Okonkwo',
    ajoldname_text_1: 'Alexander',
    ajoldname_text_3: 'Smith',
    applicantsaddress_address_1: {
      address_line_one: '12 Cedar Road',
      city: 'Leeds',
      postcode: 'LS1 4AB',
      country: 'England',
    },
    ajcurrentstatus_radios_1: 'Married/civil partnership',
    ajnationality_radios_1: 'British citizen',
    ajnationalityact_radios_1: 'Section 1 (1)',
    ajconsent_checkboxes_1: ['agreed'],
    submittersemailaddress_email_1: 'a@example.com',
    contacttelephonenumber_number_1: '+44 7700 900123',
  },
  visited: [],
  uploads: {
    ajuploadsupporting_multiupload_1: [
      { originalName: 'passport.pdf', mimeType: 'application/pdf', sizeBytes: 1024 },
    ],
  },
};

/**
 * Counts submissions and lets the test decide when the first one finishes.
 *
 * Holding the first call open is what makes the race deterministic: the second POST is guaranteed
 * to arrive while the first is still in the transaction, which is the state the defect needed.
 */
class CountingSubmissionStub {
  calls = 0;
  private release: (() => void) | null = null;
  private gate: Promise<void> | null = null;

  /** Make the next submit() hang until releaseFirst() is called. */
  holdNext(): void {
    this.gate = new Promise<void>((resolve) => {
      this.release = resolve;
    });
  }

  releaseFirst(): void {
    this.release?.();
  }

  async submit(): Promise<{ id: string; displayReference: string }> {
    this.calls += 1;
    const serial = String(this.calls).padStart(5, '0');
    if (this.gate) {
      const gate = this.gate;
      this.gate = null;
      await gate;
    }
    return { id: `id-${this.calls}`, displayReference: `KBDP2026-${serial}` };
  }
}

describe('double-submit protection', () => {
  let app: INestApplication;
  const submissions = new CountingSubmissionStub();

  /** POSTs to /check-answers that have reached the app, counted by middleware below. */
  let submitArrivals = 0;

  /**
   * Wait until `count` submit POSTs have reached the handler.
   *
   * Yields to the event loop rather than sleeping for a fixed period: it returns as soon as the
   * condition holds (usually the first tick) and cannot pass early on a slow machine. The cap is a
   * failure mode, not a timeout — if the requests never arrive the assertion that follows should
   * fail on what it measures, not hang the suite.
   */
  async function waitForArrivals(count: number): Promise<void> {
    for (let i = 0; i < 1000 && submitArrivals < count; i += 1) {
      await new Promise((r) => setImmediate(r));
    }
    expect(submitArrivals).toBeGreaterThanOrEqual(count);
  }

  beforeAll(async () => {
    const m = await Test.createTestingModule({ imports: [JourneyModule] })
      .overrideProvider(PrismaService)
      .useValue(prismaStub())
      .overrideProvider(SubmissionService)
      .useValue(submissions)
      .compile();

    const nest = m.createNestApplication<NestExpressApplication>();
    setupStaticAssets(nest);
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
    nest.use(doubleCsrfProtection);
    nest.use((req: Request, res: Response, next: NextFunction) => {
      res.locals['csrfToken'] = generateCsrfToken(req, res);
      next();
    });
    nest.use(csrfErrorHandler());

    // Count POSTs that have reached the handler, so a test can wait for the race to EXIST rather
    // than sleeping and hoping.
    //
    // Why this is the right observation point: express-session has already loaded and deserialised
    // this request's session by the time this middleware runs. So once the counter reaches 2, the
    // second request is holding its own copy of the COMPLETE journey — the state the double-click
    // defect needed — and releasing the winner can no longer change what it sees.
    //
    // This replaced `await setTimeout(50)`. That sleep did not synchronise anything: on a loaded
    // machine the winner could finish, clear the answers and save before the second request loaded
    // its session, so request 2 read an EMPTY journey and re-rendered check-answers (201) instead
    // of redirecting. The suite then failed on the 302/302 assertion roughly one run in three while
    // `calls` was correctly 1 — the test failing to build the race, not the guard failing. Made
    // deterministic by setting the sleep to 0ms, which failed every time.
    nest.use((req: Request, _res: Response, next: NextFunction) => {
      if (req.method === 'POST' && req.path === '/check-answers') submitArrivals += 1;
      next();
    });

    // Test-only route to seed a complete journey, since supertest cannot reach session
    // internals and walking 15 pages here would test the pages rather than the guard.
    //
    // Each seed gets a DISTINCT journey id by default, because that is what walking the pages
    // would produce: the real controller assigns one on the first answered page. Seeding without
    // an id would make every seeded journey fall back to the session id and quietly restore the
    // RERUN-1 behaviour this file tests for.
    //
    // `?id=` re-seeds a SPECIFIC id, which is how the POST-refresh case is modelled: the same
    // application in front of the applicant again, rather than a new one.
    let seeded = 0;
    nest.use('/__test/seed', (req: Request, res: Response) => {
      seeded += 1;
      const id = (req.query['id'] as string) ?? `seeded-journey-${seeded}`;
      req.session.journey = { ...COMPLETE, id };
      // Reported back so a test can re-seed this exact application without depending on the
      // counter's global value, which varies with test order.
      res.setHeader('x-seeded-journey-id', id);
      req.session.save(() => res.status(204).end());
    });

    app = nest;
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    submissions.calls = 0;
    submitArrivals = 0;
  });

  /**
   * A session holding a complete journey, plus the token its check-answers page rendered.
   *
   * Returns the seeded journey id so a test can re-seed THAT application (the refresh case) rather
   * than a new one — the distinction RERUN-1 turned on.
   */
  async function readyToSubmit(): Promise<{
    agent: ReturnType<typeof request.agent>;
    token: string;
    journeyId: string;
  }> {
    const agent = request.agent(app.getHttpServer());
    const seed = await agent.get('/__test/seed');
    const journeyId = seed.headers['x-seeded-journey-id'] as string;
    expect(journeyId).toBeTruthy();
    const page = await agent.get('/check-answers');
    const token = page.text.match(/name="_csrf" value="([^"]*)"/)?.[1] as string;
    expect(token).toBeTruthy();
    return { agent, token, journeyId };
  }

  it('creates ONE application from two concurrent POSTs sharing one token', async () => {
    const { agent, token } = await readyToSubmit();
    submissions.holdNext();

    // Both in flight before either completes — the double-click. Not sequential: sequential
    // POSTs are rejected by token rotation and would pass against the broken code.
    const both = Promise.all([
      agent.post('/check-answers').type('form').send({ _csrf: token }),
      agent.post('/check-answers').type('form').send({ _csrf: token }),
    ]);
    // Both requests have now loaded their sessions and reached the handler, so the race genuinely
    // exists before the winner is released.
    await waitForArrivals(2);
    submissions.releaseFirst();
    const [first, second] = await both;

    expect(submissions.calls).toBe(1);
    // Neither applicant-facing response is an error: nothing has gone wrong for them.
    expect([first.status, second.status]).toEqual([302, 302]);
  });

  it('sends the loser of the race to the confirmation, never back to the first page', async () => {
    // The specific harm of a naive fix. The second click's navigation is the one the browser
    // displays, so if the loser redirects before the winner has written the reference it arrives
    // at /application-sent, finds nothing, and is bounced to /journeytype — the start of the
    // journey the applicant has just completed, with no idea whether it was sent.
    const { agent, token } = await readyToSubmit();
    submissions.holdNext();

    const both = Promise.all([
      agent.post('/check-answers').type('form').send({ _csrf: token }),
      agent.post('/check-answers').type('form').send({ _csrf: token }),
    ]);
    await waitForArrivals(2);
    submissions.releaseFirst();
    const responses = await both;

    for (const res of responses) {
      expect(res.headers.location).toBe('/application-sent');
    }

    // And the confirmation actually renders the reference, for whichever request landed last.
    const confirmation = await agent.get('/application-sent');
    expect(confirmation.status).toBe(200);
    expect(confirmation.text).toContain('KBDP2026-00001');
  });

  it('does not submit again when the applicant re-POSTs the SAME journey after a success', async () => {
    // The POST-refresh case — the browser's "resend?" prompt. Same class as the double-click.
    //
    // Re-seeded with the SAME journey id, and that distinction is the whole point. An earlier
    // version re-seeded a fresh journey, to "prove the guard is the latch rather than the cleared
    // answers" — but a fresh journey is a NEW application, so it asserted that a second application
    // is refused, which is precisely the RERUN-1 defect. It passed against the broken code because
    // it demanded the broken behaviour. Re-seeding the same id keeps the latch under test while
    // asking for the right outcome. (Seeding is needed at all only because the handler clears the
    // answers, so check-answers renders no form and therefore no CSRF token.)
    const { agent, journeyId } = await readyToSubmit();
    const page = await agent.get('/check-answers');
    const first = await agent
      .post('/check-answers')
      .type('form')
      .send({ _csrf: page.text.match(/name="_csrf" value="([^"]*)"/)?.[1] as string });
    expect(first.status).toBe(302);
    expect(submissions.calls).toBe(1);

    await agent.get(`/__test/seed?id=${journeyId}`);
    const again = await agent.get('/check-answers');
    const resend = await agent
      .post('/check-answers')
      .type('form')
      .send({ _csrf: again.text.match(/name="_csrf" value="([^"]*)"/)?.[1] as string });

    expect(submissions.calls).toBe(1);
    expect(resend.status).toBe(302);
    expect(resend.headers.location).toBe('/application-sent');
  });

  it('SUBMITS a second, different application from the same session (RERUN-1)', async () => {
    // The regression the per-session latch caused. A legal representative filing for a second
    // client from one browser — the case /ajyourself explicitly offers. Against the broken code
    // this returned 302 to /application-sent having written nothing, and the confirmation showed
    // the FIRST client's reference: an application destroyed, on a page saying it was sent.
    const { agent } = await readyToSubmit();
    const first = await agent.get('/check-answers');
    await agent
      .post('/check-answers')
      .type('form')
      .send({ _csrf: first.text.match(/name="_csrf" value="([^"]*)"/)?.[1] as string });
    expect(submissions.calls).toBe(1);

    // A completely new application: the handler cleared the answers, so this is a fresh journey
    // with a fresh id, not a refresh of the one just sent.
    await agent.get('/__test/seed');
    const second = await agent.get('/check-answers');
    const sent = await agent
      .post('/check-answers')
      .type('form')
      .send({ _csrf: second.text.match(/name="_csrf" value="([^"]*)"/)?.[1] as string });

    // Written, not swallowed.
    expect(submissions.calls).toBe(2);
    expect(sent.headers.location).toBe('/application-sent');

    // And the second applicant sees THEIR OWN reference, not the first one's. This is the
    // assertion that fails loudest against the broken code.
    const confirmation = await agent.get('/application-sent');
    expect(confirmation.text).toContain('KBDP2026-00002');
    expect(confirmation.text).not.toContain('KBDP2026-00001');
  });

  it('shows the FIRST application its own reference when re-POSTed after a second was sent', async () => {
    // The already-sent branch has to set the display reference, not just redirect. Without that
    // line the confirmation renders whatever was sent most RECENTLY — so a legal rep refreshing
    // client A's confirmation would be shown client B's reference. A milder form of RERUN-1's harm
    // (nothing is lost), but the same conflation of "the latch" with "what to display", and it was
    // reachable with no test on it.
    const { agent, journeyId: firstId } = await readyToSubmit();
    const firstPage = await agent.get('/check-answers');
    await agent
      .post('/check-answers')
      .type('form')
      .send({ _csrf: firstPage.text.match(/name="_csrf" value="([^"]*)"/)?.[1] as string });

    // A second, different application.
    await agent.get('/__test/seed');
    const secondPage = await agent.get('/check-answers');
    await agent
      .post('/check-answers')
      .type('form')
      .send({ _csrf: secondPage.text.match(/name="_csrf" value="([^"]*)"/)?.[1] as string });
    expect(submissions.calls).toBe(2);

    // Now re-POST the FIRST application — a refresh of a tab left open on client A.
    await agent.get(`/__test/seed?id=${firstId}`);
    const revisit = await agent.get('/check-answers');
    await agent
      .post('/check-answers')
      .type('form')
      .send({ _csrf: revisit.text.match(/name="_csrf" value="([^"]*)"/)?.[1] as string });

    // Still two submissions — the first application is latched, not rewritten.
    expect(submissions.calls).toBe(2);

    const confirmation = await agent.get('/application-sent');
    expect(confirmation.text).toContain('KBDP2026-00001');
    expect(confirmation.text).not.toContain('KBDP2026-00002');
  });

  it('still refuses a double-click on the SECOND application', async () => {
    // Fixing RERUN-1 must not reopen NEW-1 for any application after the first — the latch has to
    // be per journey in both directions, not merely absent.
    const { agent } = await readyToSubmit();
    const first = await agent.get('/check-answers');
    await agent
      .post('/check-answers')
      .type('form')
      .send({ _csrf: first.text.match(/name="_csrf" value="([^"]*)"/)?.[1] as string });
    expect(submissions.calls).toBe(1);

    await agent.get('/__test/seed');
    const page = await agent.get('/check-answers');
    const token = page.text.match(/name="_csrf" value="([^"]*)"/)?.[1] as string;
    submissions.holdNext();

    const both = Promise.all([
      agent.post('/check-answers').type('form').send({ _csrf: token }),
      agent.post('/check-answers').type('form').send({ _csrf: token }),
    ]);
    // Three, not two: this test already sent one submit POST for the FIRST application above, and
    // the counter spans the test. Waiting for 2 here would be satisfied before either of the two
    // concurrent POSTs had arrived.
    await waitForArrivals(3);
    submissions.releaseFirst();
    await both;

    // Two submissions total: one for each application, not three.
    expect(submissions.calls).toBe(2);
  });
});
