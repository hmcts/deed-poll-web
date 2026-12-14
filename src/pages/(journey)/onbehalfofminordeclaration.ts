import { ONBEHALFOFMINOR_DECLARATION } from "@hmcts/deed-poll-journey";
import { createJourneyPage } from "../../journey/journey-page.js";

// Copy is transcribed from `.business_context/MoJ_forms/journey-map.md` §5.1 and the captured
// `minor-journey/Step_9_declaration-on-behalf-of-minor.html`. The statements are the legal substance of
// the deed, so they are reproduced word for word, grammar included, rather than paraphrased.
//
// The checkbox VALUE is the English sentence in both locales, as on `/ajconsent`: it is a spec field value.
// The page title is the h1, above the statements, so the legend is not the page heading.
const en = {
  title: "Make a declaration on behalf of the minor",
  statements: [
    "I/we entirely renounce, relinquish and abandon the use of their old name and on their behalf assume, adopt and determine to take and use from the date of this form the new name of the minor in substitution for their old name.",
    "the new name will at all times, in all records, deeds, documents and other writings and in all actions and proceedings as well as in all dealings and transactions and on all occasions use and subscribe the minor's new name as their name in substitution for their old name",
    "it is authorised and required that all persons at all times to designate and address the minor by the adopted new name and not by their old name",
    "and further, determine to change the minor's name notwithstanding the decision of Mr. Justice Vaisey in Re: Parrott, Cox v. Parrott 1946 [Ch]. (Only applies if changing the minor's forename)"
  ],
  fields: {
    onbehalfofminordeclaration_checkboxes_1: {
      legend: "Declaration",
      errorMessage: "You must tick the box to make the declaration on behalf of the minor",
      options: { [ONBEHALFOFMINOR_DECLARATION]: { text: ONBEHALFOFMINOR_DECLARATION } }
    }
  }
};

const cy: typeof en = {
  // TODO(welsh): English placeholder until translated.
  title: "Make a declaration on behalf of the minor",
  // TODO(welsh): English placeholders until translated.
  statements: en.statements,
  fields: {
    onbehalfofminordeclaration_checkboxes_1: {
      legend: "Datganiad",
      // TODO(welsh): English placeholder until translated.
      errorMessage: "You must tick the box to make the declaration on behalf of the minor",
      // TODO(welsh): English placeholder until translated.
      options: { [ONBEHALFOFMINOR_DECLARATION]: { text: ONBEHALFOFMINOR_DECLARATION } }
    }
  }
};

export const { GET, POST } = createJourneyPage("onbehalfofminordeclaration", { en, cy }, { view: ({ copy }) => ({ statements: copy.statements }) });
