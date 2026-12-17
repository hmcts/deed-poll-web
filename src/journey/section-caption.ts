/**
 * The caption above a journey page's heading that tells the citizen which section they are in, "Section 2 of 6: Names"
 * (plan `docs/plans/20261217-journey-section-captions.md`). The section is the page definition's; only its words are
 * here, once for every page, so a page file never carries them.
 */
import { type JourneySection, SECTION_COUNT } from "@hmcts/deed-poll-journey";
import type { Response } from "express";
import { assertMirroredCopy, type LocalisedCopy, localeCopy } from "./page-copy.js";

const SECTION_COPY: LocalisedCopy<SectionCopy> = {
  en: {
    caption: (section, total, name) => `Section ${section} of ${total}: ${name}`,
    names: {
      1: "About the application",
      2: "Names",
      3: "Applicant's details",
      4: "Nationality",
      5: "Supporting documents and declaration",
      6: "Contact details"
    }
  },
  cy: {
    // TODO(welsh): English placeholder until translated.
    caption: (section, total, name) => `Section ${section} of ${total}: ${name}`,
    names: {
      // TODO(welsh): English placeholder until translated.
      1: "About the application",
      // TODO(welsh): English placeholder until translated.
      2: "Names",
      // TODO(welsh): English placeholder until translated.
      3: "Applicant's details",
      // TODO(welsh): English placeholder until translated.
      4: "Nationality",
      // TODO(welsh): English placeholder until translated.
      5: "Supporting documents and declaration",
      // TODO(welsh): English placeholder until translated.
      6: "Contact details"
    }
  }
};

assertMirroredCopy("section captions", SECTION_COPY);

/** The caption for a page in `section`, in this request's language, or undefined on a page outside every section. */
export function sectionCaption(section: JourneySection | null, res: Response): string | undefined {
  if (section === null) return undefined;
  const copy = localeCopy(SECTION_COPY, res);
  return copy.caption(section, SECTION_COUNT, copy.names[section]);
}

interface SectionCopy {
  caption: (section: JourneySection, total: number, name: string) => string;
  names: Record<JourneySection, string>;
}
