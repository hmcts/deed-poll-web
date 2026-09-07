/**
 * Inner TDD loop for /journeytype — the service's first page.
 *
 * Spec: .business_context/MoJ_forms/journey-map.md §4.4 `/journeytype`
 * Outer acceptance: conformance harness P-1, P-1h, F-1, C-1, E1, E2, O-/journeytype
 *
 * These assertions deliberately mirror what the harness checks, but at unit speed —
 * the harness needs a running server and takes seconds per page.
 */
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import session from 'express-session';

import { JourneyModule } from './journey.module';
import { setupNunjucks } from '../nunjucks.setup';
import { PrismaService } from '../submission/prisma.service';
import { prismaStub } from '../submission/prisma.stub';

describe('/journeytype', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [JourneyModule],
    })
      // This spec renders pages and never submits, so it must not need a live database.
      .overrideProvider(PrismaService)
      .useValue(prismaStub())
      .compile();

    app = moduleRef.createNestApplication<NestExpressApplication>();
    app.use(
      session({
        secret: 'test-only-secret',
        resave: false,
        saveUninitialized: false,
      }),
    );
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    setupNunjucks(app as NestExpressApplication);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('GET', () => {
    it('serves 200', async () => {
      await request(app.getHttpServer()).get('/journeytype').expect(200);
    });

    it('is headed with the spec question as the h1', async () => {
      const res = await request(app.getHttpServer()).get('/journeytype');
      // The harness (P-1h) compares the <h1> to the spec title, so it must match exactly.
      expect(res.text).toMatch(
        /<h1[^>]*>[\s\S]*?Are you changing the name of an adult or a minor\?[\s\S]*?<\/h1>/,
      );
    });

    it('leads the <title> with the question, then the service name', async () => {
      const res = await request(app.getHttpServer()).get('/journeytype');
      // Normalise whitespace: govuk-frontend's template.njk renders the pageTitle block
      // with surrounding newlines, which is irrelevant to what a user or screen reader gets.
      const title = (res.text.match(/<title>([\s\S]*?)<\/title>/) ?? ['', ''])[1] as string;
      expect(title.replace(/\s+/g, ' ').trim()).toBe(
        'Are you changing the name of an adult or a minor? - Change your name by deed poll - GOV.UK',
      );
    });

    it('renders the journeytype_radios_1 field as radios', async () => {
      const res = await request(app.getHttpServer()).get('/journeytype');
      // Harness F-1 matches the field name by SUFFIX, so the envelope may vary. Assert the
      // attributes exist rather than their order, which the GOV.UK macro decides.
      const inputs = res.text.match(/<input[^>]*>/g) ?? [];
      const radios = inputs.filter(
        (tag) => /type="radio"/.test(tag) && /journeytype_radios_1/.test(tag),
      );
      expect(radios.length).toBe(2);
    });

    it('offers exactly the two spec options with their hints', async () => {
      const res = await request(app.getHttpServer()).get('/journeytype');
      expect(res.text).toContain('value="Adult"');
      expect(res.text).toContain('value="Minor"');
      expect(res.text).toContain('An adult is someone 18 years of age or older');
      expect(res.text).toContain('A minor is someone 17 years of age or younger');

      const radios = res.text.match(/<input[^>]*type="radio"/g) ?? [];
      expect(radios).toHaveLength(2);
    });

    it('does not preselect an answer', async () => {
      // The captured service has checked="checked" on Minor purely because that is what
      // the author selected when capturing. A real first visit must be unanswered.
      const res = await request(app.getHttpServer()).get('/journeytype');
      expect(res.text).not.toMatch(/type="radio"[^>]*checked/);
    });

    it('wraps the radios in a fieldset whose legend is the h1', async () => {
      // GOV.UK pattern for a single-question page: the legend IS the page heading, so
      // screen readers announce the question once, not twice.
      const res = await request(app.getHttpServer()).get('/journeytype');
      expect(res.text).toMatch(/<fieldset[^>]*class="[^"]*govuk-fieldset/);
      expect(res.text).toMatch(
        /<legend[^>]*>[\s\S]*?<h1[^>]*>[\s\S]*?Are you changing/,
      );
    });

    it('has no back link (it is the first page of the service)', async () => {
      const res = await request(app.getHttpServer()).get('/journeytype');
      expect(res.text).not.toContain('govuk-back-link');
    });
  });

  describe('POST', () => {
    it('routes Adult to /ajyourself (harness E1)', async () => {
      const res = await request(app.getHttpServer())
        .post('/journeytype')
        .type('form')
        .send({ 'answers[journeytype_radios_1]': 'Adult' });
      expect(res.status).toBe(302);
      expect(res.headers.location).toBe('/ajyourself');
    });

    it('routes Minor to /parentsdetails (harness E2)', async () => {
      const res = await request(app.getHttpServer())
        .post('/journeytype')
        .type('form')
        .send({ 'answers[journeytype_radios_1]': 'Minor' });
      expect(res.status).toBe(302);
      expect(res.headers.location).toBe('/parentsdetails');
    });

    it('rejects an empty answer with an error summary, not a redirect', async () => {
      // Harness I-req-/journeytype: the field is required in the spec, so an empty POST
      // must not progress.
      const res = await request(app.getHttpServer())
        .post('/journeytype')
        .type('form')
        .send({});
      expect(res.status).toBe(200);
      expect(res.text).toContain('govuk-error-summary');
      expect(res.text).toContain('Select whether you are changing the name of an adult or a minor');
    });

    it('rejects a value outside the two options', async () => {
      const res = await request(app.getHttpServer())
        .post('/journeytype')
        .type('form')
        .send({ 'answers[journeytype_radios_1]': 'Goldfish' });
      expect(res.status).toBe(200);
      expect(res.text).toContain('govuk-error-summary');
    });

    it('stores the answer in the session so check-answers can show it', async () => {
      const agent = request.agent(app.getHttpServer());
      await agent
        .post('/journeytype')
        .type('form')
        .send({ 'answers[journeytype_radios_1]': 'Adult' })
        .expect(302);
      // Revisiting shows the stored answer selected — the GOV.UK "change answer" pattern.
      const res = await agent.get('/journeytype');
      expect(res.text).toMatch(/value="Adult"[^>]*checked/);
    });

    it('rejects duplicated values for a single-value field', async () => {
      // Regression: posting the field twice produced an array, which next() compared to a
      // string and fell through to the ADULT branch — routing a minor into the wrong
      // journey. Caught in adversarial review of Phase 0.
      const res = await request(app.getHttpServer())
        .post('/journeytype')
        .type('form')
        .send('answers[journeytype_radios_1]=Minor&answers[journeytype_radios_1]=Adult');
      expect(res.status).toBe(200);
      expect(res.headers.location).toBeUndefined();
      expect(res.text).toContain('govuk-error-summary');
    });

    it('does not store a rejected value in the session', async () => {
      const agent = request.agent(app.getHttpServer());
      await agent
        .post('/journeytype')
        .type('form')
        .send({ 'answers[journeytype_radios_1]': 'Goldfish' })
        .expect(200);
      const res = await agent.get('/journeytype');
      expect(res.text).not.toContain('Goldfish');
      expect(res.text).not.toMatch(/type="radio"[^>]*checked/);
    });

    it('an error re-render preserves the error in the page title', async () => {
      const res = await request(app.getHttpServer())
        .post('/journeytype')
        .type('form')
        .send({});
      expect(res.text).toContain('<title>Error: ');
    });
  });
});
