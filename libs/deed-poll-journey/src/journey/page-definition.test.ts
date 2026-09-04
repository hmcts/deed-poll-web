import { describe, expect, it } from "vitest";
import { FIELD_BOUNDS, fieldByName, fieldNames, localisePage, type PageDefinition, withDerivedFields } from "./page-definition.js";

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

describe("fieldNames and fieldByName", () => {
  it("should list the fields a page offers, in page order", () => {
    expect(fieldNames(namePage)).toEqual(["ajnewname_text_1", "ajnewname_text_2"]);
  });

  it("should throw for a field the page does not have", () => {
    expect(() => fieldByName(namePage, "nope")).toThrow('Page "ajnewname" has no field "nope"');
  });
});
