/**
 * The remove-file route: index validation and bounds.
 *
 * Written because adversarial review of Phase 2 found `Number.isInteger(Number(body.index))`
 * accepted an EMPTY string — `Number('')` is 0 — so one blank form field silently deleted the
 * applicant's first uploaded file, with no message and no confirmation. `'1e0'` and `'0.0'`
 * coerced the same way.
 *
 * Tested here rather than by curl: the CSRF double-submit cookie rotates per response, which
 * makes shell round-trips unreliable to script. supertest's agent keeps cookies like a browser.
 */
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import session from 'express-session';

import { JourneyModule } from './journey.module';
import { setupNunjucks } from '../nunjucks.setup';
import { addUploads, emptyJourney } from './journey-session';
import { PrismaService } from '../submission/prisma.service';
import { prismaStub } from '../submission/prisma.stub';

const PAGE = '/ajuploadsupporting';
const FIELD = 'ajuploadsupporting_multiupload_1';

describe('POST /remove-file/:slug', () => {
  let app: INestApplication;

  /** Seed a session holding two files, without going through a real upload. */
  async function agentWithTwoFiles(): Promise<request.Agent> {
    const agent = request.agent(app.getHttpServer());
    await agent.get(PAGE);
    return agent;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [JourneyModule],
    })
      // Upload handling only — must not need a live database.
      .overrideProvider(PrismaService)
      .useValue(prismaStub())
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    app.use(
      session({ secret: 'test', resave: false, saveUninitialized: true }),
    );
    // Seed two held files AFTER the session middleware — mounted before it, req.session is
    // undefined and nothing is seeded.
    app.use((req: never, _res: never, next: () => void) => {
      const r = req as unknown as { session?: { journey?: unknown } };
      if (r.session && !r.session.journey) {
        const j = emptyJourney();
        addUploads(j, FIELD, [
          { originalName: 'one.pdf', mimeType: 'application/pdf', sizeBytes: 10 },
          { originalName: 'two.pdf', mimeType: 'application/pdf', sizeBytes: 20 },
        ]);
        r.session.journey = j;
      }
      next();
    });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    setupNunjucks(app as NestExpressApplication);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  /** Filenames currently listed on the page. */
  async function heldFiles(agent: request.Agent): Promise<string[]> {
    const res = await agent.get(PAGE);
    return ['one.pdf', 'two.pdf'].filter((n) => res.text.includes(n));
  }

  it('seeds two files', async () => {
    const agent = await agentWithTwoFiles();
    expect(await heldFiles(agent)).toEqual(['one.pdf', 'two.pdf']);
  });

  it.each([
    ['', 'empty string — Number("") is 0, the original bug'],
    ['1e0', 'exponent notation'],
    ['0.0', 'decimal that coerces to 0'],
    ['-1', 'negative'],
    ['999', 'out of bounds'],
    ['abc', 'not a number'],
    [' 0', 'leading space'],
    ['+0', 'signed zero'],
  ])('index=%j does not delete anything (%s)', async (index) => {
    const agent = await agentWithTwoFiles();
    const res = await agent
      .post(`/remove-file${PAGE}`)
      .type('form')
      .send({ index });
    expect(res.status).toBe(302);
    expect(await heldFiles(agent)).toEqual(['one.pdf', 'two.pdf']);
  });

  it('index omitted entirely does not delete anything', async () => {
    const agent = await agentWithTwoFiles();
    await agent.post(`/remove-file${PAGE}`).type('form').send({});
    expect(await heldFiles(agent)).toEqual(['one.pdf', 'two.pdf']);
  });

  it('index=0 removes the first file', async () => {
    const agent = await agentWithTwoFiles();
    await agent.post(`/remove-file${PAGE}`).type('form').send({ index: '0' });
    expect(await heldFiles(agent)).toEqual(['two.pdf']);
  });

  it('index=1 removes the second file', async () => {
    const agent = await agentWithTwoFiles();
    await agent.post(`/remove-file${PAGE}`).type('form').send({ index: '1' });
    expect(await heldFiles(agent)).toEqual(['one.pdf']);
  });

  it('redirects back to the page, never renders', async () => {
    const agent = await agentWithTwoFiles();
    const res = await agent
      .post(`/remove-file${PAGE}`)
      .type('form')
      .send({ index: '0' });
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(PAGE);
  });

  it('an unknown slug redirects to the start rather than 500ing', async () => {
    const agent = await agentWithTwoFiles();
    const res = await agent
      .post('/remove-file/no-such-page')
      .type('form')
      .send({ index: '0' });
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/journeytype');
  });

  it('a page with no upload field deletes nothing and does not error', async () => {
    const agent = await agentWithTwoFiles();
    const res = await agent
      .post('/remove-file/journeytype')
      .type('form')
      .send({ index: '0' });
    expect(res.status).toBe(302);
    expect(await heldFiles(agent)).toEqual(['one.pdf', 'two.pdf']);
  });

  it('a posted field name is ignored — the field comes from the page', async () => {
    // Trusting a posted field would let one page delete from another's uploads.
    const agent = await agentWithTwoFiles();
    await agent
      .post(`/remove-file${PAGE}`)
      .type('form')
      .send({ index: '0', field: 'some_other_field' });
    expect(await heldFiles(agent)).toEqual(['two.pdf']);
  });
});
