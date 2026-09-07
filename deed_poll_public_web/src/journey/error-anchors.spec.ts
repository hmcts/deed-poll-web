/**
 * Regression guard: EVERY error-summary link must point at an id that exists on the page.
 *
 * This exists because Phase 0 shipped `anchorFor()` guessing `#{name}-item-1` for radios,
 * while the GOV.UK macro renders the first item with the bare `idPrefix`. The link went
 * nowhere: a keyboard or screen-reader user activating it stayed in the summary with no
 * feedback — a silent WCAG 2.4.3 / 3.3.1 failure that renders and returns 200, so no
 * ordinary test catches it.
 *
 * Runs across every page in the registry and every field on it, so adding a page or a field
 * type in Phase 1 is covered automatically. If a new field type gets an anchor pattern that
 * does not match its macro, this fails.
 */
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import session from 'express-session';

import { JourneyModule } from './journey.module';
import { setupNunjucks } from '../nunjucks.setup';
import { PAGES } from './page-registry';
import { PrismaService } from '../submission/prisma.service';
import { prismaStub } from '../submission/prisma.stub';

describe('error summary anchors resolve to real element ids', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [JourneyModule],
    })
      // Renders error states only — must not need a live database.
      .overrideProvider(PrismaService)
      .useValue(prismaStub())
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    app.use(
      session({ secret: 'test', resave: false, saveUninitialized: false }),
    );
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    setupNunjucks(app as NestExpressApplication);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  /** All id="…" values present in the markup. */
  function idsIn(html: string): Set<string> {
    return new Set(
      [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1] as string),
    );
  }

  /** All error-summary hrefs, minus the skip link. */
  function summaryHrefs(html: string): string[] {
    const block = html.match(
      /govuk-error-summary[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/,
    );
    if (!block) return [];
    return [...block[0].matchAll(/href="#([^"]+)"/g)].map(
      (m) => m[1] as string,
    );
  }

  // EVERY page, not just those with required fields: the h1 assertion below applies to
  // content and check-answers pages too.
  //
  // Exactly one h1 per page. Four pages shipped with two — an `intro` block wrote one while
  // the field's `legendIsPageHeading` wrote another — failing WCAG 1.3.1 and 2.4.6. Neither
  // the harness (which reads $('h1').first()) nor the anchor assertions could see it. Put
  // here because this loop already covers all 25 pages, so a new page is checked
  // automatically.
  for (const page of PAGES) {
    it(`${page.slug}: has exactly one h1`, async () => {
      const res = await request(app.getHttpServer()).get(page.slug);
      expect(res.status).toBe(200);
      const h1s = res.text.match(/<h1[\s>]/g) ?? [];
      expect(h1s).toHaveLength(1);
    });
  }

  // Every page that has at least one required field can be made to error by posting nothing.
  const pagesWithRequiredFields = PAGES.filter((p) =>
    p.fields.some((f) => f.required),
  );

  for (const page of pagesWithRequiredFields) {
    it(`${page.slug}: every error link targets an existing id`, async () => {
      const res = await request(app.getHttpServer())
        .post(page.slug)
        .type('form')
        .send({});

      expect(res.status).toBe(200);
      expect(res.text).toContain('govuk-error-summary');

      const ids = idsIn(res.text);
      const hrefs = summaryHrefs(res.text);

      expect(hrefs.length).toBeGreaterThan(0);

      const broken = hrefs.filter((h) => !ids.has(h));
      expect(broken).toEqual([]);
    });

    it(`${page.slug}: error summary lists one entry per required field`, async () => {
      const res = await request(app.getHttpServer())
        .post(page.slug)
        .type('form')
        .send({});
      const required = page.fields.filter((f) => f.required).length;
      expect(summaryHrefs(res.text).length).toBe(required);
    });
  }
});
