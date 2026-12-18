import { describe, expect, it } from "vitest";
import {
  dropClearedFields,
  FIELD_BOUNDS,
  fieldByName,
  fieldNames,
  listCheckboxes,
  localisePage,
  narrowComposites,
  type PageDefinition,
  triggerHolds,
  withDerivedFields
} from "./page-definition.js";
import { AJCONSENT_DECLARATION, ajconsent } from "./pages/ajconsent.js";
import { journeytype } from "./pages/journeytype.js";

const addressPage: PageDefinition = {
  id: "applicantsaddress",
  path: "/applicantsaddress",
  backLink: "/ajoldname",
  next: () => "/ajcurrentstatus",
  fields: [{ name: "applicantsaddress_address_1", type: "address", required: true }]
};

const datePage: PageDefinition = {
  id: "dateofbirth",
  path: "/dateofbirth",
  backLink: "/placeofbirth",
  next: () => "/citizenshipsection",
  fields: [{ name: "dateofbirth_date_1", type: "date", required: true }]
};

const namePage: PageDefinition = {
  id: "ajnewname",
  path: "/ajnewname",
  backLink: "/ajyourself",
  next: () => "/ajoldname",
  fields: [
    { name: "ajnewname_text_1", type: "text", required: true },
    { name: "ajnewname_text_2", type: "text", required: false }
  ]
};

const journeyTypePage: PageDefinition = {
  id: "journeytype",
  path: "/journeytype",
  backLink: null,
  next: () => "/ajyourself",
  fields: [{ name: "journeytype_radios_1", type: "radios", required: true, options: [{ value: "Adult" }, { value: "Minor" }] }]
};

describe("withDerivedFields", () => {
  it("should apply the default maxLength for a field's type when the page states none", () => {
    const page = withDerivedFields(namePage);

    expect(page.fields.map((field) => field.maxLength)).toEqual([FIELD_BOUNDS.text, FIELD_BOUNDS.text]);
  });

  it("should never overwrite a maxLength the page states explicitly", () => {
    const page = withDerivedFields({ ...namePage, fields: [{ name: "ajnewname_text_1", type: "text", required: true, maxLength: 20 }] });

    expect(page.fields[0].maxLength).toBe(20);
  });

  it("should leave a field type with no default bound unbounded", () => {
    const page = withDerivedFields(journeyTypePage);

    expect(page.fields[0].maxLength).toBeUndefined();
  });

  it("should set hasUpload only when the page carries a file input", () => {
    const upload = withDerivedFields({ ...namePage, fields: [{ name: "ajuploadsupporting_multiupload_1", type: "multiupload", required: true }] });

    expect(withDerivedFields(namePage).hasUpload).toBe(false);
    expect(upload.hasUpload).toBe(true);
  });
});

describe("localisePage", () => {
  it("should merge copy onto the structure without mutating the definition", () => {
    const localised = localisePage(journeyTypePage, {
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
    });

    expect(localised.title).toBe("Are you changing the name of an adult or a minor?");
    expect(localised.fields[0].errorMessage).toBe("Select whether you are changing the name of an adult or a minor");
    expect(localised.fields[0].options).toEqual([
      { value: "Adult", text: "Adult", hint: "An adult is someone 18 years of age or older" },
      { value: "Minor", text: "Minor", hint: "A minor is someone 17 years of age or younger" }
    ]);
    expect(journeyTypePage.title).toBeUndefined();
    expect(journeyTypePage.fields[0].options).toEqual([{ value: "Adult" }, { value: "Minor" }]);
  });

  it("should throw when copy names a field the page does not have, so a renamed field cannot lose its label", () => {
    expect(() => localisePage(journeyTypePage, { title: "Anything", fields: { journeytype_radios_2: { legend: "Stale" } } })).toThrow(
      'Page "journeytype" has no field "journeytype_radios_2"'
    );
  });
});

describe("narrowComposites", () => {
  it("should drop a part the page does not render, which nothing else bounds the length of", () => {
    const narrowed = narrowComposites(addressPage, {
      applicantsaddress_address_1: {
        address_line_one: "1 Example Street",
        city: "Exampleton",
        postcode: "AA1 1AA",
        country: "United Kingdom",
        evil: "x".repeat(5000)
      }
    });

    expect(narrowed.applicantsaddress_address_1).toEqual({
      address_line_one: "1 Example Street",
      city: "Exampleton",
      postcode: "AA1 1AA",
      country: "United Kingdom"
    });
  });

  it("should drop an unknown part of a date composite too", () => {
    const narrowed = narrowComposites(datePage, { dateofbirth_date_1: { day: "3", month: "6", year: "1990", hour: "13" } });

    expect(narrowed.dateofbirth_date_1).toEqual({ day: "3", month: "6", year: "1990" });
  });

  it("should remove a composite made entirely of parts the page does not render", () => {
    const narrowed = narrowComposites(datePage, { dateofbirth_date_1: { nonsense: "1" } });

    expect(narrowed.dateofbirth_date_1).toBeUndefined();
  });

  it("should leave scalars, lists and unanswered composites exactly as they are", () => {
    const answers = { journeytype_radios_1: "Adult", documents_checkboxes_1: ["Passport"] };

    expect(narrowComposites(addressPage, answers)).toEqual(answers);
  });
});

describe("listCheckboxes", () => {
  it("should store a single ticked box as a one-item list, the shape deed-poll-api reads the declaration in", () => {
    const listed = listCheckboxes(ajconsent, { ajconsent_checkboxes_1: AJCONSENT_DECLARATION });

    expect(listed.ajconsent_checkboxes_1).toEqual([AJCONSENT_DECLARATION]);
  });

  it("should store ticked boxes posted as an object as the list of their values", () => {
    const listed = listCheckboxes(ajconsent, { ajconsent_checkboxes_1: { x: AJCONSENT_DECLARATION } });

    expect(listed.ajconsent_checkboxes_1).toEqual([AJCONSENT_DECLARATION]);
  });

  it("should keep a list of ticked boxes as it is", () => {
    const listed = listCheckboxes(ajconsent, { ajconsent_checkboxes_1: [AJCONSENT_DECLARATION] });

    expect(listed.ajconsent_checkboxes_1).toEqual([AJCONSENT_DECLARATION]);
  });

  it("should leave an unticked checkbox unanswered and every other field type alone", () => {
    expect(listCheckboxes(ajconsent, {})).toEqual({});
    expect(listCheckboxes(journeytype, { journeytype_radios_1: "Adult" })).toEqual({ journeytype_radios_1: "Adult" });
  });

  it("should not change the answers it was given", () => {
    const answers = { ajconsent_checkboxes_1: AJCONSENT_DECLARATION };

    listCheckboxes(ajconsent, answers);

    expect(answers.ajconsent_checkboxes_1).toBe(AJCONSENT_DECLARATION);
  });
});

describe("fieldNames and fieldByName", () => {
  it("should list the fields a page offers, in page order", () => {
    expect(fieldNames(namePage)).toEqual(["ajnewname_text_1", "ajnewname_text_2"]);
  });

  it("should throw for a field the page does not have", () => {
    expect(() => fieldByName(namePage, "nope")).toThrow('Page "ajnewname" has no field "nope"');
  });
});

describe("triggerHolds and dropClearedFields", () => {
  const reasonsPage: PageDefinition = {
    id: "reasons",
    path: "/reasons",
    backLink: null,
    next: () => "/next",
    fields: [
      { name: "reasons_checkboxes_1", type: "checkboxes", required: true, options: [{ value: "Other" }, { value: "None", exclusive: true }] },
      { name: "reasons_textarea_1", type: "textarea", required: false, clearedWhen: { field: "reasons_checkboxes_1", hasValue: ["None"] } }
    ]
  };
  const NONE = { field: "reasons_checkboxes_1", hasValue: ["None"] };

  it("should hold when a checkboxes trigger on the page lists one of the values", () => {
    expect(triggerHolds(reasonsPage, NONE, { reasons_checkboxes_1: ["None"] })).toBe(true);
  });

  it("should hold when the trigger is a bare string of one of the values", () => {
    expect(triggerHolds(reasonsPage, NONE, { reasons_checkboxes_1: "None" })).toBe(true);
  });

  it("should not hold when the list holds none of the values", () => {
    expect(triggerHolds(reasonsPage, NONE, { reasons_checkboxes_1: ["Other"] })).toBe(false);
  });

  it("should not read a list when the trigger is not a checkboxes field on the page", () => {
    expect(triggerHolds(reasonsPage, { field: "earlier_radios_1", hasValue: ["Yes"] }, { earlier_radios_1: ["Yes"] })).toBe(false);
  });

  it("should drop the cleared field and keep the rest when the trigger holds", () => {
    const answers = { reasons_checkboxes_1: ["None"], reasons_textarea_1: "Text", other_text_1: "Kept" };

    expect(dropClearedFields(reasonsPage, answers)).toEqual({ reasons_checkboxes_1: ["None"], other_text_1: "Kept" });
    expect(answers.reasons_textarea_1).toBe("Text");
  });

  it("should keep the field when the trigger does not hold", () => {
    const answers = { reasons_checkboxes_1: ["Other"], reasons_textarea_1: "Text" };

    expect(dropClearedFields(reasonsPage, answers)).toEqual(answers);
  });
});
