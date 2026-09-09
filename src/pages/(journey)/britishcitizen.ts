import { createJourneyPage } from "../../journey/journey-page.js";

// Not a captured page. Reached only by an applicant born on or before 31 December 1982 in the UK, a
// British overseas territory or a Commonwealth country, for whom section 11(1) is the limb in play.
const en = {
  title: "Are you a British citizen?",
  fields: {
    britishcitizen_radios_1: {
      legend: "Are you a British citizen?",
      legendIsPageHeading: true,
      hint: "If you are not sure, choose 'I don't know' — your application can still continue and a caseworker will check the evidence you upload.",
      errorMessage: "Select whether you are a British citizen",
      options: {
        Yes: { text: "Yes" },
        No: { text: "No" },
        "I don't know": { text: "I don't know" }
      }
    }
  }
};

const cy = {
  title: "A ydych yn ddinesydd Prydeinig?",
  fields: {
    britishcitizen_radios_1: {
      legend: "A ydych yn ddinesydd Prydeinig?",
      legendIsPageHeading: true,
      hint: "Os nad ydych yn siŵr, dewiswch 'Nid wyf yn gwybod' — gall eich cais barhau o hyd a bydd gweithiwr achos yn gwirio'r tystiolaeth a uwchlwythwch.",
      errorMessage: "Dewiswch a ydych yn ddinesydd Prydeinig",
      options: {
        Yes: { text: "Ydw" },
        No: { text: "Nac ydw" },
        "I don't know": { text: "Nid wyf yn gwybod" }
      }
    }
  }
};

export const { GET, POST } = createJourneyPage("britishcitizen", { en, cy });
