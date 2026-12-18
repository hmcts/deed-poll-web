/**
 * The Express glue between a journey page file and the journey engine.
 *
 * Every page of the applicant journey is the same request: resolve the definition, merge this
 * request's language copy into it, then render, or validate and route. Written once here so each
 * page file is only its route, its copy and its template — see `docs/plans/01-walking-skeleton.md`
 * decision 5.
 *
 * Lives outside `pages/` deliberately: `simple-router` treats every `.ts` file under `pages/` as a
 * route, so a shared helper there would be mounted as a URL.
 */
import {
  ADDRESS_PARTS,
  ALLOWED_UPLOAD_MIME_TYPES,
  type AnswerValue,
  CHECK_ANSWERS_PATH,
  clearReturnTo,
  DATE_PARTS,
  type ErrorMessage,
  type FieldDefinition,
  type FieldType,
  fieldNames,
  getJourney,
  getPageData,
  heldUploads,
  isMinorJourney,
  isParts,
  isSubmitted,
  type JourneyState,
  localisePage,
  MAX_UPLOAD_FILES,
  type PageCopy,
  type PageDefinition,
  type PageViewModel,
  pageForId,
  readPostedAnswers,
  setReturnTo,
  submitPage
} from "@hmcts/deed-poll-journey";
import type { Request, RequestHandler, Response } from "express";
import { signOut } from "../auth/sign-out.js";
import { CONFIRMATION_PATH } from "../payment/payment-paths.js";
import { respondToDraftFailure } from "./draft-failure.js";
import { type DraftOutcome, isPostedForAnotherDraft, openDraft, saveDraftPage, showDraftRevision } from "./draft-session.js";
import { assertMirroredCopy, assertOverridesBase, type CopyOverride, type LocalisedCopy, localeCopy, withOverride } from "./page-copy.js";
import { isSaveAndSignOut, showSavedUntil } from "./saved-until.js";

/**
 * Handlers for one journey page. `id` is both the registry id and the template name.
 *
 * Throws at module load if `cy` does not mirror `en`, so a page whose Welsh is missing a label
 * fails on boot rather than rendering English to a Welsh applicant. A `minorCopy` override is held to
 * the same rule, and to naming only paths the page's copy has.
 */
export function createJourneyPage<C extends PageCopy>(id: string, copy: JourneyPageCopy<C>, options: JourneyPageOptions<C> = {}): JourneyPageHandlers {
  assertMirroredCopy(id, copy);
  if (options.minorCopy) {
    assertMirroredCopy(`${id} (minor)`, options.minorCopy);
    assertOverridesBase(id, copy.en, options.minorCopy.en);
  }

  const GET: RequestHandler = async (req, res) => {
    if (lockedAfterSubmission(req, res, 302)) return;

    // The answers are in the citizen's draft, not the session: read them before anything below needs them.
    const opened = await openDraft(req);
    if (!opened.ok) return respondToDraftFailure(opened.failure, req, res);
    const loaded = await options.load?.(req);
    if (loaded && !loaded.ok) return respondToDraftFailure(loaded.failure, req, res);

    showSavedUntil(req, res);
    showDraftRevision(req, res);
    const localised = localiseFor(id, copyFor(copy, options, getJourney(req.session)), res);
    noteChangeLink(req);
    render(res, id, withPrefill(getPageData(localised.page, req.session), options.prefill?.(req)), extras(options, req, localised));
  };

  const POST: RequestHandler = async (req, res) => {
    if (lockedAfterSubmission(req, res, 303)) return;

    const showWithMessage = (localisedFor: LocalisedPage<C>, model: PageViewModel) => (message: string) =>
      render(res, id, { ...model, errors: [{ text: message, href: `#${fieldNames(localisedFor.page)[0] ?? ""}` }] }, extras(options, req, localisedFor));

    const opened = await openDraft(req);
    showDraftRevision(req, res);
    if (!opened.ok) {
      // Nothing was read, so the page is shown from what was posted: the citizen keeps their input. With no answers there
      // is no journey type to choose a copy by, so this is the base copy.
      const base = localiseFor(id, copy, res);
      const posted = {
        page: base.page,
        values: readPostedAnswers(req.body, fieldNames(base.page)),
        backLink: base.page.backLink,
        errors: [],
        fieldErrors: {}
      };
      return respondToDraftFailure(opened.failure, req, res, showWithMessage(base, posted));
    }
    showSavedUntil(req, res);
    const localised = localiseFor(id, copyFor(copy, options, getJourney(req.session)), res);

    // Before a page's own POST, which may change what the session holds (the upload page's files): a form left open while
    // "Your applications" opened another draft must touch neither.
    if (isPostedForAnotherDraft(req)) {
      return respondToDraftFailure("stale", req, res, showWithMessage(localised, getPageData(localised.page, req.session)));
    }

    // No re-render on a failed load: nothing the citizen posted is at fault, and the page cannot be shown without it.
    const loaded = await options.load?.(req);
    if (loaded && !loaded.ok) return respondToDraftFailure(loaded.failure, req, res);

    // "Save and sign out" saves the page exactly as Continue would, errors included, and then signs out instead of
    // moving on. It skips a page's own POST: a file chosen on the upload page is not kept past a sign-out anyway.
    const signingOut = isSaveAndSignOut(req);

    // A page whose POST is not just "validate and continue" — the upload page, where a request may
    // instead be attaching or withdrawing a file — handles it here and reports that it has
    // responded. Returning false falls through to the standard path.
    if (!signingOut && (await options.post?.({ req, res, ...localised }))) return;

    const state = getJourney(req.session);
    const returnTo = state.returnTo;
    const result = submitPage(localised.page, req.session, req.body);
    if (!result.valid) {
      render(res, id, result, extras(options, req, localised));
      return;
    }

    const saved = await saveDraftPage(req, localised.page);
    if (!saved.ok) {
      // Not saved, so the change link has not been followed: the next post still returns to the summary.
      if (returnTo) setReturnTo(state, returnTo);
      return respondToDraftFailure(saved.failure, req, res, showWithMessage(localised, getPageData(localised.page, req.session)));
    }

    if (signingOut) return signOut(req, res);
    res.redirect(result.next);
  };

  return { GET, POST };
}

/**
 * Render a journey page's template with a view model, for a page file whose POST is its own.
 *
 * Exported so a bespoke handler produces the same view model as `createJourneyPage` rather than a
 * near-copy of it, which is how a template ends up depending on a field only one of the two supplies.
 */
export function renderJourneyPage(res: Response, id: string, model: PageViewModel, extra: Record<string, unknown> = {}): void {
  render(res, id, model, extra);
}

/** This request's page definition and copy, with the applicant's language merged in. */
export function localiseFor<C extends PageCopy>(id: string, copy: JourneyPageCopy<C>, res: Response): LocalisedPage<C> {
  const resolved = localeCopy(copy, res);
  return { page: localisePage(pageForId(id), resolved), copy: resolved };
}

/**
 * The copy for this journey: the minor override laid over the page's own when the journey is a minor's
 * (plan `docs/plans/20261214-citizen-minor-journey.md`, decision 3). Read from the answers, so it must
 * run after `openDraft`.
 */
function copyFor<C extends PageCopy>(copy: JourneyPageCopy<C>, options: JourneyPageOptions<C>, state: JourneyState): JourneyPageCopy<C> {
  if (!options.minorCopy || !isMinorJourney(state.answers)) return copy;
  return { en: withOverride(copy.en, options.minorCopy.en), cy: withOverride(copy.cy, options.minorCopy.cy) };
}

/**
 * A filed application's answers are CLOSED — every journey page, the summary included.
 *
 * Without this the journey stayed open after submission: an applicant who pressed Back to the summary
 * and followed a change link could correct a surname, see the corrected summary, press Submit and be
 * redirected onward with no message, while `deed-poll-api` still held the name that was actually filed.
 * Nothing anywhere told them, or a caseworker, that the deed poll enrolled did not match the answers on
 * the screen. `payForJourney` refusing a submitted journey is not enough on its own, because the refusal
 * happens after the edit has already been stored and rendered.
 *
 * Straight to `/confirmation`: a filed application has been paid for and holds its reference, so there is no
 * payment left to ask about (`docs/plans/completed/20261210-govuk-pay-cutover.md`, decision 8).
 */
function lockedAfterSubmission(req: Request, res: Response, status: 302 | 303): boolean {
  if (!isSubmitted(getJourney(req.session))) return false;

  // 303 on a POST so the browser follows with a GET and cannot re-post the answer on a reload.
  res.redirect(status, CONFIRMATION_PATH);
  return true;
}

/**
 * Record, or forget, that this visit came from a check-answers change link.
 *
 * The query string is read as a MARKER only — its value is discarded and the return target comes from
 * the constant, so a hand-edited `?change=` cannot turn a form submission into a redirect anywhere it
 * chooses. Any ordinary view of a page clears the marker, so an applicant who follows a change link and
 * then keeps going forward is not bounced back to the summary by the next page they submit.
 */
function noteChangeLink(req: Request): void {
  const state = getJourney(req.session);
  if (req.query?.change === undefined) {
    clearReturnTo(state);
    return;
  }

  setReturnTo(state, CHECK_ANSWERS_PATH);
}

function extras<C extends PageCopy>(options: JourneyPageOptions<C>, req: Request, localised: LocalisedPage<C>): Record<string, unknown> {
  return options.view?.({ state: getJourney(req.session), ...localised }) ?? {};
}

/**
 * Suggested values for fields the applicant has not answered, shown on a GET only. Never stored: the page still has to
 * be posted, and `submitPage` validates what is posted, not what was suggested.
 */
function withPrefill(model: PageViewModel, prefill: Record<string, string> | undefined): PageViewModel {
  if (!prefill) return model;
  const suggested = Object.fromEntries(Object.entries(prefill).filter(([name]) => model.page.fields.some((field) => field.name === name)));
  return { ...model, values: { ...suggested, ...model.values } };
}

/**
 * Flatten the view model for Nunjucks.
 *
 * `title` is lifted out because the shared layout uses it for both `<title>` and, on pages that do
 * not make a legend the h1, the heading. Fields are reshaped rather than passed through so the
 * template never has to build a GOV.UK `items` array — Nunjucks cannot construct one without the
 * `(list.push(x), list)` trick.
 */
function render(res: Response, view: string, model: PageViewModel, extra: Record<string, unknown> = {}): void {
  res.render(view, {
    title: model.page.title,
    backLink: model.backLink,
    errors: model.errors,
    // Derived from the fields, so the form's `enctype` cannot disagree with what it contains — a
    // multipart form missing the attribute posts an empty body with no error at all.
    hasUpload: model.page.hasUpload === true,
    fields: model.page.fields.map((field) => fieldView(field, model)),
    ...extra
  });
}

function fieldView(field: FieldDefinition, model: PageViewModel): FieldView {
  return {
    name: field.name,
    // The captured service wraps every answer as `answers[fieldname]` (§1), and the conformance
    // harness posts that envelope. `readPostedAnswers` reads it back.
    inputName: `answers[${field.name}]`,
    type: field.type,
    label: field.label,
    legend: field.legend,
    legendIsPageHeading: field.legendIsPageHeading === true,
    hint: field.hint,
    autocomplete: field.autocomplete,
    // The captured `width_class_input`, as the GOV.UK modifier class. An input sized to its answer is
    // part of the question: a full-width box for a phone number invites the wrong kind of answer.
    classes: field.widthClass ? `govuk-input--width-${field.widthClass}` : undefined,
    maxLength: field.maxLength,
    value: model.values[field.name],
    errorMessage: model.fieldErrors[field.name],
    items: itemsFor(field, model.values[field.name]),
    defaultOption: field.defaultOption,
    parts: partsFor(field, model.values[field.name]),
    // The `accept` attribute is a file-picker hint and nothing more; `checkUpload` is the rule.
    // Offered anyway so an applicant browsing for a document is not shown files it will refuse.
    accept: field.type === "multiupload" ? ALLOWED_UPLOAD_MIME_TYPES.join(",") : undefined
  };
}

/**
 * GOV.UK radio, checkbox and select items, with the applicant's previous answer re-selected.
 *
 * Option text falls back to the submitted value, which is what the captured service shows — the
 * labels and the values are the same strings there. `assertMirroredCopy` is what stops a locale
 * quietly relying on that fallback.
 *
 * `checked` and `selected` are both set because the radios and select macros read different keys;
 * setting only one silently loses the applicant's answer on the other component.
 */
function itemsFor(field: FieldDefinition, value: AnswerValue | undefined): (OptionItem | DividerItem)[] | undefined {
  if (!field.options) return undefined;
  let chosen: string[] = [];
  if (typeof value === "string") chosen = [value];
  else if (Array.isArray(value)) chosen = value;

  const items = field.options.flatMap((option): (OptionItem | DividerItem)[] => {
    const item: OptionItem = {
      value: option.value,
      text: option.text ?? option.value,
      hint: option.hint ? { text: option.hint } : undefined,
      // `checked` for radios and checkboxes, `selected` for a select: the two macros read different
      // keys, and `selected` is set only where it is read so a radio item's shape stays minimal.
      checked: chosen.includes(option.value),
      ...(field.type === "select" ? { selected: chosen.includes(option.value) } : {}),
      // GOV.UK's exclusive behaviour unticks the others with JavaScript; the validator is the rule.
      ...(option.exclusive ? { behaviour: "exclusive" as const } : {})
    };
    return option.exclusive && field.divider ? [{ divider: field.divider }, item] : [item];
  });

  // A select opens on its first option, so without an empty one in front an applicant who skips the
  // question submits the first country in the register without ever choosing it. Radios have no
  // equivalent problem — an unchosen radio group submits nothing.
  if (field.type !== "select") return items;

  return [{ value: "", text: field.defaultOption ?? "", hint: undefined, checked: false, selected: chosen.length === 0 }, ...items];
}

/**
 * The inputs of an `address` or `date` composite, one per part.
 *
 * `id` is `<field name>-<part key>`, which is what `anchorFor` links the error summary to: the
 * first part's input is where focus must land, so the id the template renders and the id the
 * validator anchors to have to be derived from the same place.
 *
 * `name` keeps the captured `answers[field][part]` envelope, which Express's urlencoded parser
 * reads back as an object of parts — the shape per-part validation needs.
 */
function partsFor(field: FieldDefinition, value: AnswerValue | undefined): PartView[] | undefined {
  if (field.type !== "address" && field.type !== "date") return undefined;
  const stored = isParts(value) ? value : {};

  const parts =
    field.type === "address"
      ? ADDRESS_PARTS.map((part) => ({ key: part.key, autocomplete: part.autocomplete, classes: part.classes }))
      : DATE_PARTS.map((part) => ({ key: part.key, autocomplete: undefined, classes: `govuk-input--width-${part.widthClass}` }));

  return parts.map((part) => ({
    id: `${field.name}-${part.key}`,
    name: `answers[${field.name}][${part.key}]`,
    label: field.partLabels?.[part.key] ?? part.key,
    value: stored[part.key] ?? "",
    autocomplete: part.autocomplete,
    classes: part.classes
  }));
}

/**
 * The files held for a `multiupload` field, and how many more may be attached.
 *
 * A REMAINING count, not the static cap, because that is what the captured page states and because
 * it is the more useful number: an applicant with nine files attached needs to know they can add one
 * more, not that the limit is ten.
 */
export function uploadView(state: JourneyState, field: string): UploadView {
  const files = heldUploads(state, field);

  return {
    files: files.map((file) => ({ id: file.id, name: file.name, sizeMb: (file.size / 1024 / 1024).toFixed(1) })),
    remaining: Math.max(0, MAX_UPLOAD_FILES - files.length)
  };
}

export type JourneyPageCopy<C extends PageCopy = PageCopy> = LocalisedCopy<C>;

export interface JourneyPageOptions<C extends PageCopy> {
  /**
   * Extra template locals for a page that needs more than its fields — a content page reporting
   * something the service worked out. Called per request, with the resolved locale copy, so the
   * derived text is in the applicant's language.
   */
  view?: (context: { state: JourneyState; page: PageDefinition; copy: C }) => Record<string, unknown>;
  /**
   * Read more of the draft than its answers, after `openDraft` and before the page decides anything — check your
   * answers' held files, which the gate reads. Per page, so the other pages do not pay for a call they do not need.
   */
  load?: (req: Request) => Promise<DraftOutcome>;
  /** Values to show in fields the applicant has not answered yet, on a GET. Never stored (`withPrefill`). */
  prefill?: (req: Request) => Record<string, string> | undefined;
  /** Handle the POST. Return true when it has responded; false to validate and continue as usual. */
  post?: (context: { req: Request; res: Response; page: PageDefinition; copy: C }) => boolean | Promise<boolean>;
  /**
   * Copy for a minor's journey, laid over `en`/`cy` when `journeytype_radios_1` is Minor: the shared nationality pages
   * ask about the minor, not the person answering (spec defect D6). Option text may change; option values never do.
   */
  minorCopy?: LocalisedCopy<CopyOverride<NoInfer<C>>>;
}

export interface JourneyPageHandlers {
  GET: RequestHandler;
  POST: RequestHandler;
}

/** A page definition and copy object with one locale resolved. */
export interface LocalisedPage<C extends PageCopy> {
  page: PageDefinition;
  copy: C;
}

/** One GOV.UK radio, checkbox or select item. */
interface OptionItem {
  value: string;
  text: string;
  hint?: { text: string };
  checked: boolean;
  /** Set only on a `select`'s items — the radios and checkboxes macros read `checked`. */
  selected?: boolean;
  /** Set only on an exclusive checkbox, such as "No, there is nothing else". */
  behaviour?: "exclusive";
}

/** The "or" GOV.UK renders between the options and an exclusive one. */
interface DividerItem {
  divider: string;
}

/** One input of a composite field. */
interface PartView {
  id: string;
  name: string;
  label: string;
  value: string;
  autocomplete?: string;
  classes: string;
}

/** The held-file list for an upload page. */
interface UploadView {
  files: { id: string; name: string; sizeMb: string }[];
  remaining: number;
}

/** A field, shaped for the GOV.UK component macros. */
interface FieldView {
  /** Spec field name, used as the element id so error-summary anchors resolve. */
  name: string;
  /** Submitted name, e.g. `answers[journeytype_radios_1]`. */
  inputName: string;
  type: FieldType;
  label?: string;
  legend?: string;
  legendIsPageHeading: boolean;
  hint?: string;
  autocomplete?: string;
  /** GOV.UK width modifier class, from the field's `widthClass`. */
  classes?: string;
  maxLength?: number;
  value?: AnswerValue;
  errorMessage?: ErrorMessage;
  items?: (OptionItem | DividerItem)[];
  /** Text of a `select`'s empty leading option. */
  defaultOption?: string;
  parts?: PartView[];
  accept?: string;
}
