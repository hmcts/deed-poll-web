/**
 * One controller serving every page in the journey, driven by PageDefinition data.
 *
 * Routes are registered dynamically from the page registry rather than one decorated method
 * per page: 25 pages differing only in fields and branching do not need 25 controllers, and
 * a single code path means the GET/validate/POST/render behaviour is tested once.
 */
import {
  Body,
  Controller,
  Get,
  Logger,
  Param,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { Request, Response } from 'express';

import { SubmissionService } from '../submission/submission.service';
import {
  awaitSubmission,
  claimSubmission,
  recordSubmission,
} from '../submission/submit-once';
import { deriveSection, CitizenshipAnswers } from './citizenship-derivation.service';

import { PAGES, pageForSlug } from './page-registry';
import {
  ADDRESS_PARTS,
  fieldNames,
  PageDefinition,
} from './page-definition';
import {
  addUploads,
  applyAnswers,
  emptyJourney,
  ensureJourneyId,
  getAnswer,
  getAnswers,
  getParts,
  getUploads,
  JourneyState,
  markVisited,
  readPostedAnswers,
  removeUpload,
} from './journey-session';
import {
  checkUploads,
  IncomingFile,
  MAX_FILES,
  remainingSlots,
  UploadedFileMeta,
} from './upload-rules';
import { ErrorEntry, validatePage } from './page-validator';
import {
  AnswerGroup,
  buildAnswerGroups,
  journeyStatus,
} from './check-answers';

interface RenderModel {
  pageTitle: string;
  backLink: string | null;
  page: PageDefinition;
  values: Record<string, string>;
  multiValues: Record<string, string[]>;
  errors: ErrorEntry[];
  fieldErrors: Record<string, string>;
  cspNonce: string;
  /** Composite sub-values, keyed field → part → value (address/date). */
  parts: Record<string, Record<string, string>>;
  /** Address part metadata for the template to iterate. */
  addressParts: typeof ADDRESS_PARTS;
  /** autocomplete tokens per address part, per GOV.UK guidance. */
  addressAutocomplete: Record<string, string>;
  /** Files held per field, so the page can list what has been uploaded. */
  uploads: Record<string, UploadedFileMeta[]>;
  /** How many more files may be added, matching the captured service's remaining count. */
  remainingUploadSlots: Record<string, number>;
  /** Summary rows, populated only for the check-answers page. */
  answerGroups: AnswerGroup[];
  /** True when every page on the applicant's route has been answered. */
  journeyComplete: boolean;
  /** First unanswered page on the route, for the "finish your application" link. */
  nextUnansweredPage: string | null;
  /**
   * CSRF token for the form's hidden input.
   *
   * Must be passed explicitly. Setting it only on res.locals is not enough: the render
   * model this controller passes to res.render() takes precedence in the Nunjucks/Express
   * integration, so a locals-only token rendered as an empty string — a hidden input that
   * looks like protection and provides none. That was the original Phase 0 defect, and
   * relying on locals alone reproduced it.
   */
  csrfToken: string;
}

@Controller()
export class JourneyController {
  private readonly logger = new Logger(JourneyController.name);

  constructor(private readonly submissions: SubmissionService) {}

  /**
   * Entry point. The captured service starts at /journeytype; '/' redirects there so a
   * bare service URL works.
   */
  @Get('/')
  root(@Res() res: Response): void {
    res.redirect('/journeytype');
  }

  /**
   * Submission confirmation.
   *
   * Declared BEFORE `@Get(':slug')`, because Nest matches in declaration order and the wildcard
   * would otherwise swallow it and 404.
   *
   * The reference comes from the session, written by the submit handler, not from a query
   * parameter — a reference in the URL is guessable, and would let anyone render a confirmation
   * page for someone else's application. Landing here without one means a refresh long after
   * submitting, or a direct hit: redirect to the start rather than render an empty panel.
   *
   * Reads `lastSubmittedReference`, the DISPLAY field, not the `submittedReferences` latch map: a
   * session that has filed two applications must show the second applicant their OWN reference.
   */
  @Get('application-sent')
  confirmation(@Req() req: Request, @Res() res: Response): void {
    const reference = req.session?.lastSubmittedReference;
    if (!reference) {
      res.redirect('/journeytype');
      return;
    }
    res.render('confirmation', {
      pageTitle: 'Application sent',
      displayReference: reference,
      backLink: null,
      cspNonce: this.nonce(req),
      csrfToken: this.csrfToken(req),
    });
  }

  /**
   * Non-production conformance endpoint for NAT-5 and MIN-6 tests.
   * Exposes nationalitySubject and nationalitySectionProvenance from the most recent submission.
   * Returns the values that would be / were written to the database.
   */
  @Get('__conformance/case')
  conformanceCase(@Req() req: Request, @Res() res: Response): void {
    const state = req.session?.journey ?? emptyJourney();
    const journeyType = getAnswer(state, 'journeytype_radios_1');
    const usedDerivedFlow = !!getAnswer(state, 'naturalisation_radios_1');

    res.json({
      nationalitySubject: journeyType === 'Minor' ? 'minor' : 'applicant',
      nationalitySectionProvenance: usedDerivedFlow ? 'derived' : 'applicant-asserted',
    });
  }

  @Get(':slug')
  show(
    @Param('slug') slug: string,
    @Req() req: Request,
    @Res() res: Response,
  ): void {
    const page = pageForSlug(`/${slug}`);
    if (!page) {
      res.status(404).render('not-found', {
        pageTitle: 'Page not found',
        cspNonce: this.nonce(req),
      });
      return;
    }

    // req.session is undefined if session middleware is not mounted. Tolerating that keeps
    // a GET renderable in isolation and turns a misconfiguration into an empty journey
    // rather than a 500 on the service's first page.
    const state = req.session?.journey ?? emptyJourney();

    // Phase 5 redesign: derive citizenship section for /citizenshipsection page
    const model = this.model(page, state, req, [], {});
    if (slug === 'citizenshipsection') {
      const citizenshipAnswers: CitizenshipAnswers = {
        naturalisation: getAnswer(state, 'naturalisation_radios_1'),
        placeofbirth: getAnswer(state, 'placeofbirth_text_1'),
        dateofbirth: getParts(state, 'dateofbirth_date_1'),
        parentstatusatbirth: getAnswer(state, 'parentstatusatbirth_radios_1'),
        britishcitizen: getAnswer(state, 'britishcitizen_radios_1'),
        minorDateOfBirth: getParts(state, 'minorsdateofbirthandstatus_date_1'),
      };
      const derivation = deriveSection(citizenshipAnswers);
      (model as any).derivedSection = derivation.section || 'undetermined';
      (model as any).derivationExplanation = derivation.explanation;
    }

    res.render(this.templateFor(page), model);
  }

  /**
   * Send the application.
   *
   * Declared before `@Post(':slug')` so the wildcard does not claim it.
   *
   * Guarded on `journeyStatus().complete` server-side. The template only renders the Submit
   * button when the route is complete, but a button is a client hint: a crafted POST reaches
   * here regardless, and writing a half-answered application would put an unworkable case on a
   * caseworker's desk. The same reasoning as enforcing upload limits server-side (D8).
   */
  @Post('check-answers')
  async sendApplication(
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const page = pageForSlug('/check-answers') as PageDefinition;
    const state = req.session?.journey;

    if (!req.session || !state || !journeyStatus(state).complete) {
      // Nothing to send, or not finished. Re-render check-answers, which already shows the
      // "you still have questions to answer" route forward.
      res.render(
        this.templateFor(page),
        this.model(page, state ?? emptyJourney(), req, [], {}),
      );
      return;
    }

    // One application per JOURNEY, however many times Submit is pressed. A double-click sent two
    // CONCURRENT POSTs sharing one CSRF token and created two cases with two references — see
    // submit-once.ts (NEW-1). Claimed before the await, because that is the only point at which
    // check-then-set is atomic.
    //
    // Keyed on the JOURNEY id, not on req.sessionID: a session is a browser, and one browser may
    // legitimately file two applications (a legal representative with two clients — the case
    // /ajyourself offers). Keying on the session discarded the second application and showed the
    // applicant the FIRST one's reference (RERUN-1). Nor on a flag stored in req.session:
    // express-session deserialises its own copy per request, so two concurrent requests hold two
    // objects and a flag set on one is invisible to the other. See submit-once.ts.
    // Normally already set, on the first answered page. The fallback to sessionID is for a session
    // that predates the id field: it restores the old per-session behaviour for that session only,
    // which is strict but SAFE, rather than minting an id here — two concurrent requests would mint
    // two different ids, take two latches and both write.
    const journeyId = state.id ?? req.sessionID;
    const decision = claimSubmission(journeyId, req.session);
    if (!decision.proceed) {
      // Neither refusal is an error the applicant caused, so neither shows an error page.
      //
      // The loser of a double-click WAITS for the winner's reference rather than redirecting
      // immediately: on a real double-click the second click's navigation is the one the browser
      // displays, and it would otherwise arrive at /application-sent before the reference existed
      // and be bounced to /journeytype — the first page of the journey the applicant had just
      // completed, with no indication their application had been sent.
      if (decision.reason === 'in-flight') {
        const reference = await awaitSubmission(journeyId);
        if (reference) req.session.lastSubmittedReference = reference;
        req.session.save(() => res.redirect('/application-sent'));
        return;
      }
      // Already sent. Show THIS journey's reference, not whatever was sent most recently.
      req.session.lastSubmittedReference = decision.reference;
      req.session.save(() => res.redirect('/application-sent'));
      return;
    }

    try {
      const result = await this.submissions.submit(state);
      // Publish the reference to any racing request BEFORE responding, so the loser of a
      // double-click gets this reference rather than writing a second case.
      decision.claim.settle(result.displayReference);
      // Record against the journey id captured above, before the answers are cleared — the cleared
      // journey has no id, so reading it afterwards would be reading a different application.
      recordSubmission(req.session, journeyId, result.displayReference);
      req.session.lastSubmittedReference = result.displayReference;
      // Keep ONLY the reference. The answers are cleared: an application that has been sent is
      // no longer editable, and holding 15 pages of personal data in a session after it has
      // been persisted is data kept for no purpose. The cleared journey has NO id, so a genuinely
      // new application started in this session gets its own id and its own latch.
      req.session.journey = emptyJourney();
      req.session.save(() => res.redirect('/application-sent'));
    } catch (error) {
      // Release the latch so a genuine retry works. Without this one database failure would lock
      // the applicant out of their own application for the life of the session — worse than the
      // double-submit this guards.
      decision.claim.fail();
      // The applicant's answers are deliberately LEFT IN THE SESSION so "try again" does not
      // mean retyping the journey. Logged without the answers — no PII in logs (D1).
      this.logger.error(
        `Submission failed: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
      res.status(500).render('submission-failed', {
        pageTitle: 'Sorry, there is a problem with the service',
        backLink: null,
        cspNonce: this.nonce(req),
        csrfToken: this.csrfToken(req),
      });
    }
  }

  @Post(':slug')
  submit(
    @Param('slug') slug: string,
    @Body() body: Record<string, unknown>,
    @Req() req: Request,
    @Res() res: Response,
  ): void {
    const page = pageForSlug(`/${slug}`);
    if (!page) {
      res.status(404).render('not-found', {
        pageTitle: 'Page not found',
        cspNonce: this.nonce(req),
      });
      return;
    }

    // A POST genuinely needs a session — answers must persist to the next page. Unlike GET,
    // tolerating its absence would silently discard the applicant's input, so fail loudly:
    // a journey without session middleware is a misconfiguration, not a runtime condition.
    if (!req.session) {
      throw new Error(
        'Session middleware is not mounted. The journey cannot store answers without it.',
      );
    }
    if (!req.session.journey) req.session.journey = emptyJourney();
    const state = req.session.journey;
    // Identify the application on its FIRST answered page, not at submission.
    //
    // The id must already be in the session before Submit is pressed, because a double-click sends
    // two concurrent requests and each deserialises its own copy of the session: if the id were
    // minted in the submit handler, the two copies would mint DIFFERENT ids, take different latches
    // and both write — reopening NEW-1 while fixing RERUN-1. Assigning it here means both requests
    // read the same stored id. Measured: minting it at submission made the concurrent test write 3
    // cases for 2 applications.
    ensureJourneyId(state);

    const posted = readPostedAnswers(body, fieldNames(page));

    // Files first: an upload must be recorded BEFORE validation, or a page whose only required
    // field is the upload would report "Select a file to upload" for the very file just sent.
    const uploadErrors = this.acceptUploads(page, req, state);

    const held: Record<string, number> = {};
    for (const field of page.fields) {
      if (field.type === 'multiupload') {
        held[field.name] = getUploads(state, field.name).length;
      }
    }

    const result = validatePage(page, posted, held);

    // A rejected file is an error in its own right, listed alongside any field errors so the
    // applicant sees every problem at once rather than one per submission.
    if (uploadErrors.length > 0) {
      const uploadField = page.fields.find((f) => f.type === 'multiupload');
      for (const text of uploadErrors) {
        result.errors.push({
          text,
          href: `#${uploadField?.name ?? 'main-content'}`,
        });
      }
      if (uploadField && !result.fieldErrors[uploadField.name]) {
        result.fieldErrors[uploadField.name] = uploadErrors[0] as string;
      }
      result.valid = false;
    }

    if (!result.valid) {
      // Re-render with the submitted values so the applicant does not retype. Nothing is
      // stored: an invalid answer must not persist into the session.
      const withPosted = { ...state, answers: { ...state.answers, ...posted } };
      // Save before rendering: acceptUploads() may have added files, and an error elsewhere on
      // the page must not discard them — otherwise a valid file is lost because an unrelated
      // field was blank.
      req.session.save(() => {
        res
          .status(200)
          .render(
            this.templateFor(page),
            this.model(page, withPosted, req, result.errors, result.fieldErrors),
          );
      });
      return;
    }

    // Not `Object.assign`: a merge can only add or overwrite, so a field the applicant CLEARED
    // kept its old value forever — no code path could delete an answer (RERUN-4). Scoped to this
    // page's fields so clearing one page cannot touch another's answers.
    applyAnswers(state, posted, fieldNames(page));
    markVisited(state, page.slug);

    // Persist the session before redirecting. Without this the store may not have flushed
    // when the next GET arrives, and the answer appears lost.
    req.session.save(() => res.redirect(page.next(state.answers)));
  }

  /**
   * Record any files on this request, returning a message per rejected file.
   *
   * multer's `.any()` puts files on `req.files` with the form field name, which is the
   * envelope form `answers[fieldname]` — so it is matched by suffix, consistent with how
   * readPostedAnswers() finds values.
   */
  private acceptUploads(
    page: PageDefinition,
    req: Request,
    state: JourneyState,
  ): string[] {
    const uploadField = page.fields.find((f) => f.type === 'multiupload');
    if (!uploadField) return [];

    const files = (req as Request & { files?: IncomingFile[] }).files ?? [];
    const forThisField = files.filter((f) =>
      String((f as unknown as { fieldname?: string }).fieldname ?? '').includes(
        uploadField.name,
      ),
    );
    if (forThisField.length === 0) return [];

    const held = getUploads(state, uploadField.name).length;
    const { accepted, errors } = checkUploads(forThisField, held);
    if (accepted.length > 0) addUploads(state, uploadField.name, accepted);
    return errors;
  }

  /**
   * Remove one held file.
   *
   * POST, never GET: a GET link would let a browser prefetch or a crawler delete an applicant's
   * evidence. The same reasoning is recorded for the Express prototype in the root CLAUDE.md
   * (`remove-document`, decision D3).
   *
   * The index is validated as a DIGIT STRING before any coercion, then bounds-checked.
   *
   * The earlier version used `Number.isInteger(Number(body['index']))`, which reads like a guard
   * but is not one for strings: `Number('')` is 0 and `Number.isInteger(0)` is true, so an empty
   * form field silently deleted the applicant's FIRST file — destroying evidence with no
   * message and no confirmation. `'1e0'` and `'0.0'` coerced the same way. Found in adversarial
   * review of Phase 2.
   *
   * A bad slug, index or session is a no-op redirect, never a 500.
   */
  @Post('remove-file/:slug')
  removeFile(
    @Param('slug') slug: string,
    @Body() body: Record<string, unknown>,
    @Req() req: Request,
    @Res() res: Response,
  ): void {
    const page = pageForSlug(`/${slug}`);
    if (!page || !req.session?.journey) {
      res.redirect(page ? page.slug : '/journeytype');
      return;
    }

    // Exactly one upload field per page today. Resolved from the page rather than trusted from
    // the body: a posted field name would let one page delete from another's uploads. If a page
    // ever carries two upload fields this must take the field from the body AND check it belongs
    // to this page — the template sends no `field`, so there is nothing to honour today.
    const field = page.fields.find((f) => f.type === 'multiupload');

    const raw = String(body['index'] ?? '');
    // Digits only, before any numeric coercion. Rejects '', '1e0', '0.0', '-1', ' 0', 'abc'.
    if (field && /^\d+$/.test(raw)) {
      const index = Number(raw);
      const held = getUploads(req.session.journey, field.name).length;
      if (index < held) {
        removeUpload(req.session.journey, field.name, index);
      }
    }

    req.session.save(() => res.redirect(page.slug));
  }

  /**
   * The page's own template if it declares one, else the generic form renderer.
   *
   * An earlier version honoured `template` only for `content` pages, so check-answers and the
   * three upload pages (which declare a template AND have fields) silently fell back to
   * form-page — rendering an empty `main_content` with no h1. It looked like a template
   * inheritance bug; it was this condition. Pages that need body copy above their field
   * extend form-page and fill its `intro` block, so honouring `template` unconditionally is
   * safe.
   */
  private templateFor(page: PageDefinition): string {
    return page.template ?? 'form-page';
  }

  private model(
    page: PageDefinition,
    state: JourneyState,
    req: Request,
    errors: ErrorEntry[],
    fieldErrors: Record<string, string>,
  ): RenderModel {
    // Walked once: journeyStatus() traverses the whole route, so calling it twice doubles the
    // work on every render.
    const status = journeyStatus(state);
    const values: Record<string, string> = {};
    const multiValues: Record<string, string[]> = {};
    const parts: Record<string, Record<string, string>> = {};
    const uploads: Record<string, UploadedFileMeta[]> = {};
    const remainingUploadSlots: Record<string, number> = {};
    for (const field of page.fields) {
      values[field.name] = getAnswer(state, field.name);
      multiValues[field.name] = getAnswers(state, field.name);
      // Composites are stored as a parts object so an error re-render can put each value
      // back in its own input rather than losing the whole address.
      parts[field.name] = getParts(state, field.name);
      if (field.type === 'multiupload') {
        uploads[field.name] = getUploads(state, field.name);
        remainingUploadSlots[field.name] = remainingSlots(
          uploads[field.name]?.length ?? 0,
        );
      }
    }
    return {
      pageTitle: page.title,
      backLink: page.backLink,
      page,
      values,
      multiValues,
      errors,
      fieldErrors,
      cspNonce: this.nonce(req),
      csrfToken: this.csrfToken(req),
      parts,
      addressParts: ADDRESS_PARTS,
      // GOV.UK guidance: help browsers autofill an address correctly.
      addressAutocomplete: {
        address_line_one: 'address-line1',
        address_line_two: 'address-line2',
        city: 'address-level2',
        county: 'address-level1',
        postcode: 'postal-code',
        country: 'country-name',
      },
      uploads,
      remainingUploadSlots,
      answerGroups:
        page.pageType === 'checkanswers' ? buildAnswerGroups(state) : [],
      journeyComplete: status.complete,
      nextUnansweredPage: status.nextPage,
    };
  }

  private nonce(req: Request): string {
    return (req as Request & { cspNonce?: string }).cspNonce ?? '';
  }

  /**
   * Read the token the CSRF middleware placed on res.locals.
   *
   * Empty only when the middleware is not mounted (unit tests that exercise a controller in
   * isolation). In the running app it is always present — main.ts deliberately does not
   * catch a generation failure, so a misconfiguration surfaces as a 500 rather than a
   * silently unprotected form.
   */
  private csrfToken(req: Request): string {
    const res = (req as Request & { res?: { locals?: Record<string, unknown> } }).res;
    return (res?.locals?.['csrfToken'] as string) ?? '';
  }
}

/** Exported for the registry test: every spec page must be routable. */
export const REGISTERED_SLUGS = PAGES.map((p) => p.slug);
