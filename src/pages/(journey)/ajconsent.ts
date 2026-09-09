import { AJCONSENT_DECLARATION } from "@hmcts/deed-poll-journey";
import { createJourneyPage } from "../../journey/journey-page.js";

// Copy is transcribed verbatim from `.business_context/MoJ_forms/journey-map.md` §6. The declaration
// itself is the legal substance of what the applicant is agreeing to, so it is reproduced word for
// word rather than paraphrased.
//
// The checkbox VALUE is the English sentence in both locales — it is a spec field value the harness
// matches on. What the Welsh applicant reads is the option's `text`.
const en = {
  title: "Declaration",
  fields: {
    ajconsent_checkboxes_1: {
      legend: "Declaration",
      legendIsPageHeading: true,
      errorMessage: "You must tick the box to declare that the information you have given is true",
      options: { [AJCONSENT_DECLARATION]: { text: AJCONSENT_DECLARATION } }
    }
  }
};

const cy: typeof en = {
  title: "Datganiad",
  fields: {
    ajconsent_checkboxes_1: {
      legend: "Datganiad",
      legendIsPageHeading: true,
      errorMessage: "Rhaid i chi dicio'r blwch i ddatgan bod yr wybodaeth a roddwyd gennych yn wir",
      options: {
        [AJCONSENT_DECLARATION]: {
          text: "Drwy dicio'r blwch hwn, rwyf yn datgan bod yr holl wybodaeth a roddwyd yn wir a bod y dogfennau a ddarparwyd yn ddilys"
        }
      }
    }
  }
};

export const { GET, POST } = createJourneyPage("ajconsent", { en, cy });
