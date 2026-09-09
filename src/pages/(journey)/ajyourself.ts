import { createJourneyPage } from "../../journey/journey-page.js";

// Copy is transcribed from `.business_context/MoJ_forms/journey-map.md` §4.4. The option keys are
// the submitted values, which in this service are also the captured labels — hence the repetition.
const en = {
  title: "Are you applying to change your own name?",
  fields: {
    ajyourself_radios_1: {
      legend: "Are you applying to change your own name?",
      legendIsPageHeading: true,
      errorMessage: "Select whether you are applying to change your own name",
      options: {
        "Yes, I am changing my own name": { text: "Yes, I am changing my own name" },
        "No, I am a legal representative changing a client's name": {
          text: "No, I am a legal representative changing a client's name"
        },
        "No, I am completing this form on behalf of someone else, who is unable to complete the form": {
          text: "No, I am completing this form on behalf of someone else, who is unable to complete the form",
          hint: "You will be asked to upload a consent letter on the next page to confirm you have the applicant's consent to make the application"
        }
      }
    }
  }
};

const cy = {
  title: "A ydych yn gwneud cais i newid eich enw eich hun?",
  fields: {
    ajyourself_radios_1: {
      legend: "A ydych yn gwneud cais i newid eich enw eich hun?",
      legendIsPageHeading: true,
      errorMessage: "Dewiswch a ydych yn gwneud cais i newid eich enw eich hun",
      options: {
        "Yes, I am changing my own name": { text: "Ydw, rwy'n newid fy enw fy hun" },
        "No, I am a legal representative changing a client's name": {
          text: "Nac ydw, rwy'n gynrychiolydd cyfreithiol sy'n newid enw cleient"
        },
        "No, I am completing this form on behalf of someone else, who is unable to complete the form": {
          text: "Nac ydw, rwy'n llenwi'r ffurflen hon ar ran rhywun arall, nad yw'n gallu llenwi'r ffurflen",
          hint: "Gofynnir i chi uwchlwytho llythyr cydsyniad ar y dudalen nesaf i gadarnhau bod gennych gydsyniad y ceisydd i wneud y cais"
        }
      }
    }
  }
};

export const { GET, POST } = createJourneyPage("ajyourself", { en, cy });
