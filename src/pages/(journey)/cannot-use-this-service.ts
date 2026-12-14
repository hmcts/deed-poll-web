import { createJourneyPage } from "../../journey/journey-page.js";

// Not a captured page. Today an applicant born outside the UK, a British overseas territory and the
// Commonwealth is trapped on `/ajnationality`, a three-option radio list with no "none of these" that
// cannot describe them (spec defect D5, MIN-9). Stating the position plainly is the fix.
//
// It says MAY not, and Continue still works, because the date/place → section mapping this conclusion
// rests on is unvalidated — see `libs/deed-poll-journey/src/journey/citizenship-derivation.ts`. Telling
// someone they are ineligible on the strength of an unreviewed rule would be the worse error.
const en = {
  title: "You may not be able to use this service",
  body: [
    "This service is for people who are British citizens, citizens of a British overseas territory, or Commonwealth citizens.",
    "From what you have told us about where and when you were born, you may not be in one of those groups."
  ],
  whatNext: "What you can do",
  whatNextOptions: [
    "Continue with your application. A caseworker will look at the evidence you upload and decide.",
    "Go back and change your answers if you think you entered something by mistake."
  ]
};

const cy: typeof en = {
  title: "Efallai na fyddwch yn gallu defnyddio'r gwasanaeth hwn",
  body: [
    "Mae'r gwasanaeth hwn ar gyfer pobl sy'n ddinasyddion Prydeinig, yn ddinasyddion tiriogaeth dramor Brydeinig, neu'n ddinasyddion y Gymanwlad.",
    "O'r hyn a ddywedoch wrthym am ble a phryd y cawsoch eich geni, efallai nad ydych yn un o'r grwpiau hynny."
  ],
  whatNext: "Beth allwch chi ei wneud",
  whatNextOptions: [
    "Parhau â'ch cais. Bydd gweithiwr achos yn edrych ar y tystiolaeth a uwchlwythwch ac yn penderfynu.",
    "Mynd yn ôl a newid eich atebion os ydych yn meddwl eich bod wedi nodi rhywbeth ar gam."
  ]
};

// On the minor route the question is about the minor, not the person answering (spec defect D6), worded as
// `.business_context/MoJ_forms/minor-journey-nationality-redesign.md` §4.1 proposes. Laid over the copy above when the
// journey type is Minor; option values are untouched.
const minorEn = {
  body: [
    "This service is for people who are British citizens, citizens of a British overseas territory, or Commonwealth citizens.",
    "From what you have told us about where and when the minor was born, the minor may not be in one of those groups."
  ]
};

// TODO(welsh): the second line is an English placeholder awaiting translation; the first is the page's own Welsh.
const minorCy = {
  body: [
    "Mae'r gwasanaeth hwn ar gyfer pobl sy'n ddinasyddion Prydeinig, yn ddinasyddion tiriogaeth dramor Brydeinig, neu'n ddinasyddion y Gymanwlad.",
    "From what you have told us about where and when the minor was born, the minor may not be in one of those groups."
  ]
};

export const { GET, POST } = createJourneyPage("cannot-use-this-service", { en, cy }, { minorCopy: { en: minorEn, cy: minorCy }, view: ({ copy }) => copy });
