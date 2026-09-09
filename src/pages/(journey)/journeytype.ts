import { createJourneyPage } from "../../journey/journey-page.js";

// Copy is transcribed from `.business_context/MoJ_forms/journey-map.md` §4.4. `title` repeats the
// legend on purpose: the legend is the h1, and defect D2 is a page whose <title> and <h1> disagree.
const en = {
  title: "Are you changing the name of an adult or a minor?",
  fields: {
    journeytype_radios_1: {
      legend: "Are you changing the name of an adult or a minor?",
      legendIsPageHeading: true,
      errorMessage: "Select whether you are changing the name of an adult or a minor",
      options: {
        Adult: { text: "Adult", hint: "An adult is someone 18 years of age or older" },
        Minor: { text: "Minor", hint: "A minor is someone 17 years of age or younger" }
      }
    }
  }
};

const cy = {
  title: "A ydych yn newid enw oedolyn neu blentyn dan oed?",
  fields: {
    journeytype_radios_1: {
      legend: "A ydych yn newid enw oedolyn neu blentyn dan oed?",
      legendIsPageHeading: true,
      errorMessage: "Dewiswch a ydych yn newid enw oedolyn neu blentyn dan oed",
      options: {
        Adult: { text: "Oedolyn", hint: "Mae oedolyn yn rhywun 18 oed neu'n hŷn" },
        Minor: { text: "Plentyn dan oed", hint: "Mae plentyn dan oed yn rhywun 17 oed neu'n iau" }
      }
    }
  }
};

export const { GET, POST } = createJourneyPage("journeytype", { en, cy });
