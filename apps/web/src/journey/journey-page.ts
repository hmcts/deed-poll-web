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
  type AnswerValue,
  type ErrorMessage,
  type FieldDefinition,
  type FieldType,
  getPageData,
  isParts,
  localisePage,
  type PageCopy,
  type PageDefinition,
  type PageViewModel,
  pageForId,
  submitPage
} from "@hmcts/deed-poll-journey";
import type { RequestHandler, Response } from "express";

/**
 * Handlers for one journey page. `id` is both the registry id and the template name.
 *
 * Throws at module load if `cy` does not mirror `en`, so a page whose Welsh is missing a label
 * fails on boot rather than rendering English to a Welsh applicant.
 */
export function createJourneyPage(id: string, copy: JourneyPageCopy): JourneyPageHandlers {
  assertMirroredCopy(id, copy);

  const GET: RequestHandler = async (req, res) => {
    const page = localise(id, copy, res);
    render(res, id, getPageData(page, req.session));
  };

  const POST: RequestHandler = async (req, res) => {
    const page = localise(id, copy, res);
    const result = submitPage(page, req.session, req.body);

    if (result.valid) {
      res.redirect(result.next);
      return;
    }

    render(res, id, result);
  };

  return { GET, POST };
}

/**
 * Every leaf path in a copy object, so two locales can be compared by structure.
 *
 * Structure rather than a key-by-key type: a locale object is nested three deep (page → field →
 * option) and TypeScript cannot express "the same option keys" across two literals.
 */
function assertMirroredCopy(id: string, copy: JourneyPageCopy): void {
  const en = copyPaths(copy.en);
  const cy = new Set(copyPaths(copy.cy));
  const missing = en.filter((path) => !cy.has(path));
  const extra = [...cy].filter((path) => !en.includes(path));

  if (missing.length || extra.length) {
    throw new Error(
      `Page "${id}" cy copy does not mirror en.` +
        (missing.length ? ` Missing from cy: ${missing.join(", ")}.` : "") +
        (extra.length ? ` Not in en: ${extra.join(", ")}.` : "")
    );
  }
}

function copyPaths(value: unknown, prefix = ""): string[] {
  if (value === null || typeof value !== "object") return [prefix];
  return Object.entries(value).flatMap(([key, child]) => copyPaths(child, prefix ? `${prefix}.${key}` : key));
}

function localise(id: string, copy: JourneyPageCopy, res: Response): PageDefinition {
  return localisePage(pageForId(id), res.locals.locale === "cy" ? copy.cy : copy.en);
}

/**
 * Flatten the view model for Nunjucks.
 *
 * `title` is lifted out because the shared layout uses it for both `<title>` and, on pages that do
 * not make a legend the h1, the heading. Fields are reshaped rather than passed through so the
 * template never has to build a GOV.UK `items` array — Nunjucks cannot construct one without the
 * `(list.push(x), list)` trick.
 */
function render(res: Response, view: string, model: PageViewModel): void {
  res.render(view, {
    title: model.page.title,
    backLink: model.backLink,
    errors: model.errors,
    fields: model.page.fields.map((field) => fieldView(field, model))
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
    maxLength: field.maxLength,
    value: model.values[field.name],
    errorMessage: model.fieldErrors[field.name],
    items: itemsFor(field, model.values[field.name]),
    parts: partsFor(field, model.values[field.name])
  };
}

/**
 * GOV.UK radio and checkbox items, with the applicant's previous answer re-checked.
 *
 * Option text falls back to the submitted value, which is what the captured service shows — the
 * labels and the values are the same strings there. `assertMirroredCopy` is what stops a locale
 * quietly relying on that fallback.
 */
function itemsFor(field: FieldDefinition, value: AnswerValue | undefined): OptionItem[] | undefined {
  if (!field.options) return undefined;
  const selected = value === undefined ? [] : Array.isArray(value) ? value : [String(value)];

  return field.options.map((option) => ({
    value: option.value,
    text: option.text ?? option.value,
    hint: option.hint ? { text: option.hint } : undefined,
    checked: selected.includes(option.value)
  }));
}

/**
 * The inputs of an `address` composite, one per part.
 *
 * `id` is `<field name>-<part key>`, which is what `anchorFor` links the error summary to: the
 * first part's input is where focus must land, so the id the template renders and the id the
 * validator anchors to have to be derived from the same place.
 *
 * `name` keeps the captured `answers[field][part]` envelope, which Express's urlencoded parser
 * reads back as an object of parts — the shape per-part validation needs.
 */
function partsFor(field: FieldDefinition, value: AnswerValue | undefined): PartView[] | undefined {
  if (field.type !== "address") return undefined;
  const stored = isParts(value) ? value : {};

  return ADDRESS_PARTS.map((part) => ({
    id: `${field.name}-${part.key}`,
    name: `answers[${field.name}][${part.key}]`,
    label: field.partLabels?.[part.key] ?? part.key,
    value: stored[part.key] ?? "",
    autocomplete: part.autocomplete,
    classes: part.classes
  }));
}

export interface JourneyPageCopy {
  en: PageCopy;
  cy: PageCopy;
}

export interface JourneyPageHandlers {
  GET: RequestHandler;
  POST: RequestHandler;
}

/** One GOV.UK radio or checkbox item. */
interface OptionItem {
  value: string;
  text: string;
  hint?: { text: string };
  checked: boolean;
}

/** One input of a composite field. */
interface PartView {
  id: string;
  name: string;
  label: string;
  value: string;
  autocomplete: string;
  classes: string;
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
  maxLength?: number;
  value?: AnswerValue;
  errorMessage?: ErrorMessage;
  items?: OptionItem[];
  parts?: PartView[];
}
