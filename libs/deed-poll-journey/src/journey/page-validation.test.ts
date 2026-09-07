import { describe, expect, it } from "vitest";
import type { PageDefinition } from "./page-definition.js";
import { withDerivedFields } from "./page-definition.js";
import { validatePage } from "./page-validation.js";

const page = (fields: PageDefinition["fields"]): PageDefinition =>
  withDerivedFields({ id: "test", path: "/test", backLink: null, next: () => "/next", fields });

describe("validatePage", () => {
  it("should accept a page whose every required field is answered", () => {
    const definition = page([
      { name: "ajnewname_text_1", type: "text", required: true, label: "Applicant's new forenames" },
      { name: "ajnewname_text_2", type: "text", required: false, label: "Applicant's new middle names" }
    ]);

    const result = validatePage(definition, { ajnewname_text_1: "Ada" });

    expect(result).toEqual({ valid: true, errors: [], fieldErrors: {} });
  });

  it("should report every missing required field in page order, each linked to its own input", () => {
    const definition = page([
      { name: "ajnewname_text_1", type: "text", required: true, errorMessage: "Enter the applicant's new forenames" },
      { name: "ajnewname_text_2", type: "text", required: false },
      { name: "ajnewname_text_3", type: "text", required: true, errorMessage: "Enter the applicant's new surname" }
    ]);

    const result = validatePage(definition, {});

    expect(result.valid).toBe(false);
    expect(result.errors).toEqual([
      { text: "Enter the applicant's new forenames", href: "#ajnewname_text_1" },
      { text: "Enter the applicant's new surname", href: "#ajnewname_text_3" }
    ]);
    expect(result.fieldErrors).toEqual({
      ajnewname_text_1: { text: "Enter the applicant's new forenames" },
      ajnewname_text_3: { text: "Enter the applicant's new surname" }
    });
  });

  it("should derive a message naming the field when a page states none", () => {
    const definition = page([
      {
        name: "journeytype_radios_1",
        type: "radios",
        required: true,
        legend: "Are you changing the name of an adult or a minor?",
        options: [{ value: "Adult" }]
      },
      { name: "ajnewname_text_1", type: "text", required: true, label: "Applicant's new forenames" }
    ]);

    const result = validatePage(definition, {});

    expect(result.errors.map((error) => error.text)).toEqual(["Select are you changing the name of an adult or a minor?", "Enter applicant's new forenames"]);
  });

  it("should reject a value outside the offered options, so a tampered form cannot store arbitrary text", () => {
    const definition = page([
      {
        name: "journeytype_radios_1",
        type: "radios",
        required: true,
        options: [{ value: "Adult" }, { value: "Minor" }],
        errorMessage: "Select whether you are changing the name of an adult or a minor"
      }
    ]);

    const result = validatePage(definition, { journeytype_radios_1: "Something else" });

    expect(result.errors).toEqual([{ text: "Select whether you are changing the name of an adult or a minor", href: "#journeytype_radios_1" }]);
  });

  it("should reject a single-value field posted more than once rather than guessing which value was meant", () => {
    const definition = page([
      { name: "journeytype_radios_1", type: "radios", required: true, options: [{ value: "Adult" }, { value: "Minor" }], errorMessage: "Select an option" }
    ]);

    const result = validatePage(definition, { journeytype_radios_1: ["Adult", "Minor"] });

    expect(result.errors).toEqual([{ text: "Select an option", href: "#journeytype_radios_1" }]);
  });

  it("should accept several selections on a checkboxes field and reject an unoffered one", () => {
    const definition = page([
      {
        name: "documents_checkboxes_1",
        type: "checkboxes",
        required: true,
        options: [{ value: "Birth certificate" }, { value: "Passport" }],
        errorMessage: "Select the documents you are sending"
      }
    ]);

    expect(validatePage(definition, { documents_checkboxes_1: ["Birth certificate", "Passport"] }).valid).toBe(true);
    expect(validatePage(definition, { documents_checkboxes_1: ["Birth certificate", "Driving licence"] }).valid).toBe(false);
  });

  it("should bound a free-text answer by the default for its type", () => {
    const definition = page([{ name: "ajnewname_text_1", type: "text", required: true, label: "Applicant's new forenames" }]);

    const result = validatePage(definition, { ajnewname_text_1: "a".repeat(101) });

    expect(result.errors).toEqual([{ text: "Applicant's new forenames must be 100 characters or fewer", href: "#ajnewname_text_1" }]);
  });

  it("should check an email address for a plausible shape", () => {
    const definition = page([{ name: "submittersemailaddress_email_1", type: "email", required: true, label: "Email address" }]);

    expect(validatePage(definition, { submittersemailaddress_email_1: "ada@example.com" }).valid).toBe(true);
    expect(validatePage(definition, { submittersemailaddress_email_1: "ada-at-example" }).errors).toEqual([
      { text: "Enter an email address in the correct format, like name@example.com", href: "#submittersemailaddress_email_1" }
    ]);
  });

  it("should not apply a numeric rule to a phone number, since the captured service's rule rejects real numbers", () => {
    const definition = page([{ name: "contacttelephonenumber_tel_1", type: "tel", required: true, label: "Contact number" }]);

    expect(validatePage(definition, { contacttelephonenumber_tel_1: "+44 (0)113 496 0000 ext 12" }).valid).toBe(true);
  });

  it("should reject a number field containing anything but digits, including internal whitespace", () => {
    const definition = page([{ name: "minorsdateofbirthandstatus_number_1", type: "number", required: true, label: "Age of the minor", max: 17 }]);

    expect(validatePage(definition, { minorsdateofbirthandstatus_number_1: "16" }).valid).toBe(true);
    expect(validatePage(definition, { minorsdateofbirthandstatus_number_1: "1 6" }).errors).toEqual([
      { text: "Age of the minor must be a number", href: "#minorsdateofbirthandstatus_number_1" }
    ]);
    expect(validatePage(definition, { minorsdateofbirthandstatus_number_1: "18" }).errors).toEqual([
      { text: "Age of the minor must be 17 or lower", href: "#minorsdateofbirthandstatus_number_1" }
    ]);
  });

  describe("composites", () => {
    const addressPage = page([
      {
        name: "applicantsaddress_address_1",
        type: "address",
        required: true,
        legend: "Applicant's address",
        errorMessage: "Enter the applicant's address",
        partLabels: {
          address_line_one: "Address line 1",
          address_line_two: "Address line 2",
          city: "Town or city",
          county: "County",
          postcode: "Postcode",
          country: "Country"
        }
      }
    ]);

    const complete = { address_line_one: "1 High Street", city: "Leeds", postcode: "LS1 1AA", country: "United Kingdom" };

    it("should accept an address with every required part and no optional part", () => {
      expect(validatePage(addressPage, { applicantsaddress_address_1: complete }).valid).toBe(true);
    });

    it("should anchor the error at the first part's input, which is where focus must land", () => {
      const result = validatePage(addressPage, {});

      expect(result.errors).toEqual([{ text: "Enter the applicant's address", href: "#applicantsaddress_address_1-address_line_one" }]);
    });

    it("should name only the missing parts when the applicant has filled some of them in", () => {
      const result = validatePage(addressPage, { applicantsaddress_address_1: { address_line_one: "1 High Street", country: "United Kingdom" } });

      expect(result.errors).toEqual([{ text: "Enter town or city, postcode", href: "#applicantsaddress_address_1-address_line_one" }]);
    });

    it("should bound each part, rather than returning as soon as every part is present", () => {
      const result = validatePage(addressPage, { applicantsaddress_address_1: { ...complete, postcode: "LS1 1AA LS1 1AA" } });

      expect(result.errors).toEqual([{ text: "Postcode must be 10 characters or fewer", href: "#applicantsaddress_address_1-address_line_one" }]);
    });

    it("should check the postcode shape for a UK address, in either language's country name", () => {
      const message = "Enter a full UK postcode";
      const anchor = "#applicantsaddress_address_1-address_line_one";

      expect(validatePage(addressPage, { applicantsaddress_address_1: { ...complete, postcode: "LS1" } }).errors).toEqual([{ text: message, href: anchor }]);
      expect(validatePage(addressPage, { applicantsaddress_address_1: { ...complete, postcode: "LS1", country: "Cymru" } }).errors).toEqual([
        { text: message, href: anchor }
      ]);
    });

    it("should leave an overseas postcode alone, so a permanent address abroad can still be given", () => {
      const overseas = { address_line_one: "1 Rue Example", city: "Paris", postcode: "75008", country: "France" };

      expect(validatePage(addressPage, { applicantsaddress_address_1: overseas }).valid).toBe(true);
    });

    const dobPage = page([{ name: "dateofbirth_date_1", type: "date", required: true, legend: "Date of birth", errorMessage: "Enter the date of birth" }]);

    it("should accept a real date in the past", () => {
      expect(validatePage(dobPage, { dateofbirth_date_1: { day: "3", month: "6", year: "1980" } }).valid).toBe(true);
    });

    it("should reject an impossible calendar date, an out-of-range part and a future date of birth", () => {
      const anchor = "#dateofbirth_date_1-day";

      expect(validatePage(dobPage, { dateofbirth_date_1: { day: "31", month: "2", year: "1980" } }).errors).toEqual([
        { text: "Date of birth must be a real date", href: anchor }
      ]);
      expect(validatePage(dobPage, { dateofbirth_date_1: { day: "99", month: "99", year: "99999" } }).errors).toEqual([
        { text: "Date of birth must include a real year", href: anchor }
      ]);
      expect(validatePage(dobPage, { dateofbirth_date_1: { day: "99", month: "6", year: "1980" } }).errors).toEqual([
        { text: "Date of birth must include a real day", href: anchor }
      ]);
      expect(validatePage(dobPage, { dateofbirth_date_1: { day: "3", month: "99", year: "1980" } }).errors).toEqual([
        { text: "Date of birth must include a real month", href: anchor }
      ]);
      expect(validatePage(dobPage, { dateofbirth_date_1: { day: "1", month: "1", year: "3000" } }).errors).toEqual([
        { text: "Date of birth must be in the past", href: anchor }
      ]);
    });

    it("should accept a future date when the field says the date need not be past", () => {
      const hearing = page([{ name: "hearing_date_1", type: "date", required: true, legend: "Hearing date", mustBePast: false }]);

      expect(validatePage(hearing, { hearing_date_1: { day: "1", month: "1", year: "3000" } }).valid).toBe(true);
    });

    it("should reject a part-filled optional composite, since half an address is not an answer", () => {
      const optional = page([{ name: "optional_address_1", type: "address", required: false, legend: "Address", partLabels: { city: "Town or city" } }]);

      expect(validatePage(optional, {}).valid).toBe(true);
      expect(validatePage(optional, { optional_address_1: { address_line_one: "1 High Street" } }).valid).toBe(false);
    });
  });

  describe("conditionally required fields", () => {
    const definition = page([
      { name: "ajnationalityact_radios_1", type: "radios", required: true, options: [{ value: "Section 1 (1)" }, { value: "None of the above apply" }] },
      {
        name: "ajnationalityact_text_1",
        type: "text",
        required: false,
        label: "Tell us how the applicant is a British citizen",
        requiredWhen: { field: "ajnationalityact_radios_1", hasValue: ["None of the above apply"] }
      }
    ]);

    it("should leave the free-text field optional when the trigger option is not selected", () => {
      expect(validatePage(definition, { ajnationalityact_radios_1: "Section 1 (1)" }).valid).toBe(true);
    });

    it("should require the free-text field when the trigger option is selected, so no application arrives with no citizenship section", () => {
      const result = validatePage(definition, { ajnationalityact_radios_1: "None of the above apply" });

      expect(result.errors).toEqual([{ text: "Enter tell us how the applicant is a British citizen", href: "#ajnationalityact_text_1" }]);
    });
  });

  describe("uploads", () => {
    const definition = page([{ name: "ajuploadsupporting_multiupload_1", type: "multiupload", required: true, errorMessage: "Select a file to upload" }]);

    it("should be satisfied by files already held from an earlier request", () => {
      expect(validatePage(definition, {}, { ajuploadsupporting_multiupload_1: 2 }).valid).toBe(true);
    });

    it("should report the field when no file is held", () => {
      expect(validatePage(definition, {}).errors).toEqual([{ text: "Select a file to upload", href: "#ajuploadsupporting_multiupload_1" }]);
    });
  });
});
