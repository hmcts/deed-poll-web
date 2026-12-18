/**
 * The words for each `/courtconsideration` code, read by the page and by `/check-answers`, so the summary shows the
 * citizen exactly what they ticked. A first version for the business to review
 * (`docs/plans/completed/20261218-citizen-court-consideration.md`, decision 4). The codes are the api's and never change.
 */
export const COURT_CONSIDERATION_OPTIONS = {
  en: {
    NonPublication: "The applicant does not want their change of name published in The Gazette",
    DomesticAbuse: "There are domestic abuse concerns",
    SeparatedOrEstranged: "The applicant is separated or estranged from their family",
    DeclarantRequirementsNotMet: "The applicant has not known anyone for 10 years who can make the statutory declaration",
    Other: "Something else",
    None: "No, there is nothing else"
  },
  // TODO(welsh): English placeholders awaiting translation.
  cy: {
    NonPublication: "The applicant does not want their change of name published in The Gazette",
    DomesticAbuse: "There are domestic abuse concerns",
    SeparatedOrEstranged: "The applicant is separated or estranged from their family",
    DeclarantRequirementsNotMet: "The applicant has not known anyone for 10 years who can make the statutory declaration",
    Other: "Something else",
    None: "No, there is nothing else"
  }
};

/** On the minor route the person answering is the parent and the subject is the minor; only these three change. */
export const MINOR_COURT_CONSIDERATION_OPTIONS = {
  en: {
    NonPublication: "I do not want the minor's change of name published in The Gazette",
    SeparatedOrEstranged: "The minor's parents are separated or estranged",
    DeclarantRequirementsNotMet: "I have not known anyone for 10 years who can make the statutory declaration"
  },
  // TODO(welsh): English placeholders awaiting translation.
  cy: {
    NonPublication: "I do not want the minor's change of name published in The Gazette",
    SeparatedOrEstranged: "The minor's parents are separated or estranged",
    DeclarantRequirementsNotMet: "I have not known anyone for 10 years who can make the statutory declaration"
  }
};

/** The page's option copy, `{ code: { text } }`, from a code-to-text map. */
export function optionCopy<T extends Record<string, string>>(texts: T): { [K in keyof T]: { text: string } } {
  return Object.fromEntries(Object.entries(texts).map(([code, text]) => [code, { text }])) as { [K in keyof T]: { text: string } };
}
