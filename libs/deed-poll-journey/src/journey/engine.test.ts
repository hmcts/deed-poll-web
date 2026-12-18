import type { Session } from "express-session";
import { describe, expect, it } from "vitest";
import { getJourney, setReturnTo } from "./answer-store.js";
import { getPageData, getPreviousPage, submitPage } from "./engine.js";
import { type PageDefinition, withDerivedFields } from "./page-definition.js";
import { pageForId } from "./page-registry.js";
import { AJCONSENT_DECLARATION, ajconsent } from "./pages/ajconsent.js";

const fakeSession = (): Session => ({}) as unknown as Session;

const journeyTypePage = withDerivedFields({
  id: "journeytype",
  path: "/journeytype",
  backLink: "https://www.gov.uk/change-name-deed-poll",
  next: (answers) => (answers.journeytype_radios_1 === "Minor" ? "/parentsdetails" : "/ajyourself"),
  fields: [
    {
      name: "journeytype_radios_1",
      type: "radios",
      required: true,
      options: [{ value: "Adult" }, { value: "Minor" }],
      errorMessage: "Select whether you are changing the name of an adult or a minor"
    }
  ]
} satisfies PageDefinition);

const newNamePage = withDerivedFields({
  id: "ajnewname",
  path: "/ajnewname",
  backLink: "/ajyourself",
  next: () => "/ajoldname",
  fields: [
    { name: "ajnewname_text_1", type: "text", required: true, errorMessage: "Enter the applicant's new forenames" },
    { name: "ajnewname_text_2", type: "text", required: false },
    { name: "ajnewname_text_3", type: "text", required: true, errorMessage: "Enter the applicant's new surname" }
  ]
} satisfies PageDefinition);

const reasonsPage = withDerivedFields({
  id: "reasons",
  path: "/reasons",
  backLink: null,
  next: () => "/next",
  fields: [
    { name: "reasons_checkboxes_1", type: "checkboxes", required: true, options: [{ value: "Other" }, { value: "None", exclusive: true }] },
    {
      name: "reasons_textarea_1",
      type: "textarea",
      required: false,
      requiredWhen: { field: "reasons_checkboxes_1", hasValue: ["Other"] },
      clearedWhen: { field: "reasons_checkboxes_1", hasValue: ["None"] }
    }
  ]
} satisfies PageDefinition);

describe("getPageData", () => {
  it("should return the answers already stored for this page's fields only", () => {
    const session = fakeSession();
    getJourney(session).answers = { journeytype_radios_1: "Adult", ajnewname_text_1: "Ada" };

    const model = getPageData(newNamePage, session);

    expect(model.values).toEqual({ ajnewname_text_1: "Ada" });
    expect(model.errors).toEqual([]);
    expect(model.fieldErrors).toEqual({});
  });

  it("should record the visit so the next page can resolve its back link", () => {
    const session = fakeSession();

    getPageData(journeyTypePage, session);
    getPageData(newNamePage, session);

    expect(getJourney(session).visited).toEqual(["/journeytype", "/ajnewname"]);
  });
});

describe("submitPage", () => {
  it("should store the answers and resolve the next page when the submission is valid", () => {
    const session = fakeSession();

    const result = submitPage(newNamePage, session, { answers: { ajnewname_text_1: "Ada", ajnewname_text_3: "Lovelace" } });

    expect(result).toEqual({ valid: true, next: "/ajoldname" });
    expect(getJourney(session).answers).toEqual({ ajnewname_text_1: "Ada", ajnewname_text_3: "Lovelace" });
    expect(getJourney(session).visited).toEqual(["/ajnewname"]);
  });

  it("should store a single ticked declaration as a list, which is the shape deed-poll-api submits", () => {
    const session = fakeSession();

    // A form with one ticked box posts a bare string, exactly as a browser sends `/ajconsent`.
    const result = submitPage(ajconsent, session, { answers: { ajconsent_checkboxes_1: AJCONSENT_DECLARATION } });

    expect(result).toEqual({ valid: true, next: "/submittersemailaddress" });
    expect(getJourney(session).answers.ajconsent_checkboxes_1).toEqual([AJCONSENT_DECLARATION]);
  });

  it("should drop a cleared field rather than validate or store it when its trigger holds the clearing value", () => {
    const session = fakeSession();
    getJourney(session).answers.reasons_textarea_1 = "Typed before choosing None";

    const result = submitPage(reasonsPage, session, { answers: { reasons_checkboxes_1: "None", reasons_textarea_1: "x".repeat(1001) } });

    expect(result).toEqual({ valid: true, next: "/next" });
    expect(getJourney(session).answers).toEqual({ reasons_checkboxes_1: ["None"] });
  });

  it("should keep the posted text for re-display when the page is refused with a cleared field", () => {
    const session = fakeSession();

    const result = submitPage(reasonsPage, session, { answers: { reasons_checkboxes_1: ["Other", "None"], reasons_textarea_1: "My explanation" } });

    expect(result.valid).toBe(false);
    expect(result.valid === false && result.values.reasons_textarea_1).toBe("My explanation");
    expect(getJourney(session).answers).toEqual({});
  });

  it("should store the text trimmed when its trigger requires it", () => {
    const session = fakeSession();

    submitPage(reasonsPage, session, { answers: { reasons_checkboxes_1: "Other", reasons_textarea_1: "  Please consider this  " } });

    expect(getJourney(session).answers).toEqual({ reasons_checkboxes_1: ["Other"], reasons_textarea_1: "Please consider this" });
  });

  it("should resolve the branch the answers select", () => {
    const adult = submitPage(journeyTypePage, fakeSession(), { answers: { journeytype_radios_1: "Adult" } });
    const minor = submitPage(journeyTypePage, fakeSession(), { answers: { journeytype_radios_1: "Minor" } });

    expect(adult).toEqual({ valid: true, next: "/ajyourself" });
    expect(minor).toEqual({ valid: true, next: "/parentsdetails" });
  });

  it("should return per-field errors and store nothing when the submission is invalid", () => {
    const session = fakeSession();

    const result = submitPage(newNamePage, session, { answers: { ajnewname_text_2: "Byron" } });

    expect(result.valid).toBe(false);
    if (result.valid) throw new Error("expected the submission to be rejected");
    expect(result.errors).toEqual([
      { text: "Enter the applicant's new forenames", href: "#ajnewname_text_1" },
      { text: "Enter the applicant's new surname", href: "#ajnewname_text_3" }
    ]);
    expect(result.fieldErrors).toEqual({
      ajnewname_text_1: { text: "Enter the applicant's new forenames" },
      ajnewname_text_3: { text: "Enter the applicant's new surname" }
    });
    expect(getJourney(session).answers).toEqual({});
    expect(getJourney(session).visited).toEqual([]);
  });

  it("should return the posted values so the rejected form re-renders what the applicant typed", () => {
    const result = submitPage(newNamePage, fakeSession(), { answers: { ajnewname_text_1: "Ada" } });

    if (result.valid) throw new Error("expected the submission to be rejected");
    expect(result.values).toEqual({ ajnewname_text_1: "Ada" });
  });

  it("should reject a required field cleared on a second pass rather than falling back to the stored answer", () => {
    const session = fakeSession();
    submitPage(newNamePage, session, { answers: { ajnewname_text_1: "Ada", ajnewname_text_3: "Lovelace" } });

    const result = submitPage(newNamePage, session, { answers: { ajnewname_text_1: "", ajnewname_text_3: "Lovelace" } });

    expect(result.valid).toBe(false);
    expect(getJourney(session).answers).toEqual({ ajnewname_text_1: "Ada", ajnewname_text_3: "Lovelace" });
  });

  it("should never store a posted value for an upload field when a crafted POST supplies one", () => {
    const session = fakeSession();
    const state = getJourney(session);
    state.uploads = { evidence_multiupload_1: [{ id: "1", name: "letter.pdf", mimeType: "application/pdf", size: 10 }] };
    const uploadPage = withDerivedFields({
      id: "evidence",
      path: "/evidence",
      backLink: "/ajyourself",
      next: () => "/ajnewname",
      fields: [{ name: "evidence_multiupload_1", type: "multiupload", required: true }]
    } satisfies PageDefinition);

    const result = submitPage(uploadPage, session, { answers: { evidence_multiupload_1: "not a file" } });

    expect(result).toEqual({ valid: true, next: "/ajnewname" });
    expect(state.answers).toEqual({});
  });

  it("should delete an optional answer the applicant has withdrawn", () => {
    const session = fakeSession();
    submitPage(newNamePage, session, { answers: { ajnewname_text_1: "Ada", ajnewname_text_2: "Byron", ajnewname_text_3: "Lovelace" } });

    submitPage(newNamePage, session, { answers: { ajnewname_text_1: "Ada", ajnewname_text_2: "", ajnewname_text_3: "Lovelace" } });

    expect(getJourney(session).answers).toEqual({ ajnewname_text_1: "Ada", ajnewname_text_3: "Lovelace" });
  });
});

describe("getPreviousPage", () => {
  it("should point at the page actually visited before this one, not at a fixed previous page", () => {
    const session = fakeSession();
    getPageData(journeyTypePage, session);

    expect(getPreviousPage(newNamePage, session)).toBe("/journeytype");
  });

  it("should keep pointing at the same page when the applicant returns to one already visited", () => {
    const session = fakeSession();
    getPageData(journeyTypePage, session);
    getPageData(newNamePage, session);

    expect(getPreviousPage(newNamePage, session)).toBe("/journeytype");
  });

  it("should fall back to the definition's back link when there is no trail, as on a deep link", () => {
    expect(getPreviousPage(newNamePage, fakeSession())).toBe("/ajyourself");
    expect(getPreviousPage(journeyTypePage, fakeSession())).toBe("https://www.gov.uk/change-name-deed-poll");
  });

  it("should fall back to the definition's back link for the first page of the trail", () => {
    const session = fakeSession();
    getPageData(journeyTypePage, session);

    expect(getPreviousPage(journeyTypePage, session)).toBe("https://www.gov.uk/change-name-deed-poll");
  });

  describe("after the applicant changes branch at /ajyourself", () => {
    const LEGAL_REPRESENTATIVE = "No, I am a legal representative changing a client's name";
    const ON_BEHALF = "No, I am completing this form on behalf of someone else, who is unable to complete the form";
    const OWN_NAME = "Yes, I am changing my own name";

    const journeyAt = (answer: string, visited: string[]): Session => {
      const session = fakeSession();
      const state = getJourney(session);
      state.answers = { journeytype_radios_1: "Adult", ajyourself_radios_1: answer };
      state.visited = visited;
      return session;
    };

    it("should send /legalrepresentative back to the consent letter when legal rep became on behalf", () => {
      const session = journeyAt(ON_BEHALF, ["/journeytype", "/ajyourself", "/legalrepresentative", "/ajnewname", "/consentlettertolodgeonbehalfofanadult"]);

      expect(getPreviousPage(pageForId("legalrepresentative"), session)).toBe("/consentlettertolodgeonbehalfofanadult");
    });

    it("should send /ajnewname back to /legalrepresentative when own name became legal rep", () => {
      const session = journeyAt(LEGAL_REPRESENTATIVE, ["/journeytype", "/ajyourself", "/ajnewname", "/legalrepresentative"]);

      expect(getPreviousPage(pageForId("ajnewname"), session)).toBe("/legalrepresentative");
    });

    it("should send /ajnewname back to /ajyourself when legal rep became own name", () => {
      const session = journeyAt(OWN_NAME, ["/journeytype", "/ajyourself", "/legalrepresentative", "/ajnewname"]);

      expect(getPreviousPage(pageForId("ajnewname"), session)).toBe("/ajyourself");
    });
  });

  it("should point back at the summary while the applicant is following a change link", () => {
    const session = fakeSession();
    getPageData(journeyTypePage, session);
    setReturnTo(getJourney(session), "/check-answers");

    expect(getPreviousPage(newNamePage, session)).toBe("/check-answers");
  });
});

describe("a change link from the summary", () => {
  it("should return to the summary instead of continuing forward", () => {
    const session = fakeSession();
    setReturnTo(getJourney(session), "/check-answers");

    const result = submitPage(newNamePage, session, { answers: { ajnewname_text_1: "Ada", ajnewname_text_3: "Lovelace" } });

    expect(result).toEqual({ valid: true, next: "/check-answers" });
  });

  it("should apply to one submission only, so the journey resumes forward afterwards", () => {
    const session = fakeSession();
    setReturnTo(getJourney(session), "/check-answers");
    submitPage(newNamePage, session, { answers: { ajnewname_text_1: "Ada", ajnewname_text_3: "Lovelace" } });

    const again = submitPage(newNamePage, session, { answers: { ajnewname_text_1: "Ada", ajnewname_text_3: "Lovelace" } });

    expect(again).toEqual({ valid: true, next: "/ajoldname" });
  });

  it("should survive a rejected submission, so a corrected answer still returns to the summary", () => {
    const session = fakeSession();
    setReturnTo(getJourney(session), "/check-answers");
    submitPage(newNamePage, session, { answers: { ajnewname_text_1: "" } });

    const corrected = submitPage(newNamePage, session, { answers: { ajnewname_text_1: "Ada", ajnewname_text_3: "Lovelace" } });

    expect(corrected).toEqual({ valid: true, next: "/check-answers" });
  });
});
