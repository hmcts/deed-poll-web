import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PageDefinition } from "./page-definition.js";
import { localisePage, withDerivedFields } from "./page-definition.js";
import { isOptionalPage, validatePage } from "./page-validation.js";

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

  it("should bound a free-text answer by the default for its type, using the field's own copy", () => {
    const definition = page([
      {
        name: "ajnewname_text_1",
        type: "text",
        required: true,
        label: "Applicant's new forenames",
        errors: { tooLong: "Applicant's new forenames must be 100 characters or fewer" }
      }
    ]);

    const result = validatePage(definition, { ajnewname_text_1: "a".repeat(101) });

    expect(result.errors).toEqual([{ text: "Applicant's new forenames must be 100 characters or fewer", href: "#ajnewname_text_1" }]);
  });

  it("should fall back to a message naming no field when a bounded field carries no copy for the rule", () => {
    const definition = page([{ name: "ajnewname_text_1", type: "text", required: true, label: "Applicant's new forenames" }]);

    const result = validatePage(definition, { ajnewname_text_1: "a".repeat(101) });

    // Deliberately subject-free. The message used to be assembled as `${label ?? legend} ${clause}`,
    // which on a page whose field has only a legend produced "What is your date of birth? must include
    // a real day" — and in Welsh, that question with an English clause bolted on.
    expect(result.errors).toEqual([{ text: "Your answer must be 100 characters or fewer", href: "#ajnewname_text_1" }]);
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
    const definition = page([
      {
        name: "minorsdateofbirthandstatus_number_1",
        type: "number",
        required: true,
        label: "Age of the minor",
        max: 17,
        errors: { format: "Age of the minor must be a number", tooHigh: "Age of the minor must be 17 or lower" }
      }
    ]);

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

    // A date field has no `label` — its question is the fieldset legend — so every message beyond
    // "you have not answered this" has to come from `errors.date`. The fixture carries the same shape
    // the real `/dateofbirth` copy does, in both languages.
    const dobPage = page([
      {
        name: "dateofbirth_date_1",
        type: "date",
        required: true,
        legend: "What is your date of birth?",
        errorMessage: "Enter the date of birth",
        errors: {
          date: {
            day: "Date of birth must include a real day",
            month: "Date of birth must include a real month",
            year: "Date of birth must include a real year",
            invalid: "Date of birth must be a real date",
            future: "Date of birth must be in the past"
          }
        }
      }
    ]);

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

    it("should report a date problem in Welsh when the page's Welsh copy has been merged in", () => {
      const welsh = localisePage(page([{ name: "dateofbirth_date_1", type: "date", required: true }]), {
        title: "Beth yw eich dyddiad geni?",
        fields: {
          dateofbirth_date_1: {
            legend: "Beth yw eich dyddiad geni?",
            errorMessage: "Nodwch eich dyddiad geni",
            errors: {
              date: {
                day: "Rhaid i'r dyddiad geni gynnwys diwrnod dilys",
                month: "Rhaid i'r dyddiad geni gynnwys mis dilys",
                year: "Rhaid i'r dyddiad geni gynnwys blwyddyn ddilys",
                invalid: "Rhaid i'r dyddiad geni fod yn ddyddiad dilys",
                future: "Rhaid i'r dyddiad geni fod yn y gorffennol"
              }
            }
          }
        }
      });

      // The regression this guards: every rule but presence used to produce a hard-coded English string,
      // so a Welsh applicant who mistyped a day read "Beth yw eich dyddiad geni? must include a real day".
      expect(validatePage(welsh, { dateofbirth_date_1: { day: "99", month: "6", year: "1980" } }).errors).toEqual([
        { text: "Rhaid i'r dyddiad geni gynnwys diwrnod dilys", href: "#dateofbirth_date_1-day" }
      ]);
      expect(validatePage(welsh, { dateofbirth_date_1: { day: "1", month: "1", year: "3000" } }).errors).toEqual([
        { text: "Rhaid i'r dyddiad geni fod yn y gorffennol", href: "#dateofbirth_date_1-day" }
      ]);
    });

    it("should fall back to a sentence naming no field when a date field carries no copy for its rules", () => {
      const bare = page([{ name: "dateofbirth_date_1", type: "date", required: true, legend: "What is your date of birth?" }]);

      expect(validatePage(bare, { dateofbirth_date_1: { day: "99", month: "6", year: "1980" } }).errors).toEqual([
        { text: "The date must include a real day", href: "#dateofbirth_date_1-day" }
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

    it.each([{ trigger: ["None of the above apply"] }, { trigger: { value: "None of the above apply" } }])(
      "should reject a non-scalar trigger without coercing it (%#)",
      ({ trigger }) => {
        const result = validatePage(definition, { ajnationalityact_radios_1: trigger });
        expect(result.valid).toBe(false);
        expect(result.errors.map((error) => error.href)).toEqual(["#ajnationalityact_radios_1"]);
      }
    );

    it("should leave the free-text field optional when the trigger option is not selected", () => {
      expect(validatePage(definition, { ajnationalityact_radios_1: "Section 1 (1)" }).valid).toBe(true);
    });

    it("should require the free-text field when the trigger option is selected, so no application arrives with no citizenship section", () => {
      const result = validatePage(definition, { ajnationalityact_radios_1: "None of the above apply" });

      expect(result.errors).toEqual([{ text: "Enter tell us how the applicant is a British citizen", href: "#ajnationalityact_text_1" }]);
    });
  });

  describe("a textarea", () => {
    const definition = page([
      {
        name: "reason_textarea_1",
        type: "textarea",
        required: true,
        errorMessage: "Tell us more",
        errors: { tooLong: "Tell us more must be 1,000 characters or fewer" }
      }
    ]);
    // 999 characters and one CRLF: 1,001 code units, 1,000 characters as the api counts them.
    const atLimitWithCrlf = `${"a".repeat(500)}\r\n${"b".repeat(499)}`;

    it("should default its maxLength to 1,000 when the field states none", () => {
      expect(definition.fields[0].maxLength).toBe(1000);
    });

    it("should accept 1,000 characters when a CRLF counts as one", () => {
      expect(validatePage(definition, { reason_textarea_1: atLimitWithCrlf }).valid).toBe(true);
    });

    it("should count a lone CR as one character when it accepts the text at 1,000", () => {
      expect(validatePage(definition, { reason_textarea_1: `${"a".repeat(500)}\r${"b".repeat(499)}` }).valid).toBe(true);
    });

    it("should refuse 1,001 characters when a CRLF counts as one", () => {
      const result = validatePage(definition, { reason_textarea_1: `${atLimitWithCrlf}c` });

      expect(result.errors).toEqual([{ text: "Tell us more must be 1,000 characters or fewer", href: "#reason_textarea_1" }]);
    });

    it("should count the trimmed text when surrounding whitespace would take it over the limit", () => {
      expect(validatePage(definition, { reason_textarea_1: `  \r\n${"a".repeat(1000)}\r\n  ` }).valid).toBe(true);
    });

    it("should report the missing message when the text is only whitespace", () => {
      expect(validatePage(definition, { reason_textarea_1: " \r\n " }).errors).toEqual([{ text: "Tell us more", href: "#reason_textarea_1" }]);
    });

    it("should count every code unit when the field opts out of counting line breaks once", () => {
      const strict = page([{ name: "reason_textarea_1", type: "textarea", required: true, lineBreaksCountOnce: false }]);

      expect(validatePage(strict, { reason_textarea_1: atLimitWithCrlf }).valid).toBe(false);
    });
  });

  describe("an exclusive checkbox option", () => {
    const definition = page([
      {
        name: "reasons_checkboxes_1",
        type: "checkboxes",
        required: true,
        options: [{ value: "NonPublication" }, { value: "Other" }, { value: "None", exclusive: true }],
        errorMessage: "Select a reason",
        errors: { exclusive: "Select 'No' on its own, or untick it" }
      }
    ]);

    it("should accept the exclusive value when it is ticked on its own", () => {
      expect(validatePage(definition, { reasons_checkboxes_1: ["None"] }).valid).toBe(true);
    });

    it("should accept several non-exclusive values when they are ticked together", () => {
      expect(validatePage(definition, { reasons_checkboxes_1: ["NonPublication", "Other"] }).valid).toBe(true);
    });

    it("should refuse the exclusive value when it is ticked with another", () => {
      const result = validatePage(definition, { reasons_checkboxes_1: ["Other", "None"] });

      expect(result.errors).toEqual([{ text: "Select 'No' on its own, or untick it", href: "#reasons_checkboxes_1" }]);
    });

    it("should refuse a box ticked twice, which deed-poll-api refuses at payment start", () => {
      const result = validatePage(definition, { reasons_checkboxes_1: ["Other", "Other"] });

      expect(result.errors).toEqual([{ text: "Select a reason", href: "#reasons_checkboxes_1" }]);
    });

    it("should report the missing message rather than the exclusive one when a value is not an option", () => {
      const result = validatePage(definition, { reasons_checkboxes_1: ["None", "Forged"] });

      expect(result.errors).toEqual([{ text: "Select a reason", href: "#reasons_checkboxes_1" }]);
    });
  });

  describe("a field required by a checkboxes trigger", () => {
    const definition = page([
      {
        name: "reasons_checkboxes_1",
        type: "checkboxes",
        required: true,
        options: [{ value: "NonPublication" }, { value: "Other" }, { value: "None", exclusive: true }]
      },
      {
        name: "reason_textarea_1",
        type: "textarea",
        required: false,
        errorMessage: "Tell us what you want the court to consider",
        requiredWhen: { field: "reasons_checkboxes_1", hasValue: ["NonPublication", "Other"] }
      }
    ]);

    it("should require the text when the list holds one of the trigger values", () => {
      const result = validatePage(definition, { reasons_checkboxes_1: ["Other"] });

      expect(result.errors).toEqual([{ text: "Tell us what you want the court to consider", href: "#reason_textarea_1" }]);
    });

    it("should require the text when a single ticked box arrives as a bare string", () => {
      expect(validatePage(definition, { reasons_checkboxes_1: "NonPublication" }).valid).toBe(false);
    });

    it("should leave the text optional when the list holds none of the trigger values", () => {
      expect(validatePage(definition, { reasons_checkboxes_1: ["None"] }).valid).toBe(true);
    });

    it("should accept the text when the trigger requires it and it is given", () => {
      expect(validatePage(definition, { reasons_checkboxes_1: ["NonPublication", "Other"], reason_textarea_1: "Please" }).valid).toBe(true);
    });

    it("should not require the text when its clearedWhen also holds, so None with a reason gets only the exclusive error", () => {
      const cleared = page([
        { ...definition.fields[0], errors: { exclusive: "Select None on its own" } },
        { ...definition.fields[1], clearedWhen: { field: "reasons_checkboxes_1", hasValue: ["None"] } }
      ]);

      const result = validatePage(cleared, { reasons_checkboxes_1: ["None", "Other"] });

      expect(result.errors).toEqual([{ text: "Select None on its own", href: "#reasons_checkboxes_1" }]);
    });
  });

  describe("isOptionalPage", () => {
    it("should be true when every field is optional", () => {
      expect(isOptionalPage(page([{ name: "evidence_multiupload_1", type: "multiupload", required: false }]), {})).toBe(true);
    });

    it("should be false when any field is required", () => {
      expect(isOptionalPage(page([{ name: "evidence_multiupload_1", type: "multiupload", required: true }]), {})).toBe(false);
    });

    it("should be false when a requiredWhen trigger makes an optional field required", () => {
      const definition = page([{ name: "other_text_1", type: "text", required: false, requiredWhen: { field: "earlier_radios_1", hasValue: ["Yes"] } }]);

      expect(isOptionalPage(definition, { earlier_radios_1: "Yes" })).toBe(false);
      expect(isOptionalPage(definition, { earlier_radios_1: "No" })).toBe(true);
    });

    it("should be false when the page has no fields", () => {
      expect(isOptionalPage(page([]), {})).toBe(false);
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

describe("email shape edge cases", () => {
  it.each([
    ["ada@example.com", true],
    ["ada@.example.com", true],
    ["ada@example..com", true],
    ["ada@example.com.", true],
    ["ada@..", false],
    ["ada@...", true],
    ["ada@.com", false],
    ["ada@example.", false],
    ["ada@@example.com", false],
    ["ada@exam ple.com", false],
    [`ada@${".".repeat(20000)} `, false],
    [`ada@${".".repeat(20000)}@`, false]
  ])("should preserve email shape validation (%#)", (value, valid) => {
    const definition = page([{ name: "email", type: "email", required: true, label: "Email" }]);
    expect(validatePage(definition, { email: value }).valid).toBe(valid);
  });
});

describe("a date the subject must be younger than", () => {
  const anchor = "#minorsdateofbirthandstatus_date_1-day";
  const minorPage = page([
    {
      name: "minorsdateofbirthandstatus_date_1",
      type: "date",
      required: true,
      mustBePast: true,
      youngerThanYears: 18,
      legend: "What is the minor's date of birth?",
      errors: {
        date: {
          day: "Day",
          month: "Month",
          year: "Year",
          invalid: "Invalid",
          future: "Future",
          tooOld: "The minor must be under 18"
        }
      }
    }
  ]);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T12:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("should refuse with the copy's tooOld when the date makes the subject 18 today", () => {
    const result = validatePage(minorPage, { minorsdateofbirthandstatus_date_1: { day: "14", month: "12", year: "2008" } });

    expect(result.errors).toEqual([{ text: "The minor must be under 18", href: anchor }]);
  });

  it("should refuse a date of birth of tomorrow in London as in the future", () => {
    const result = validatePage(minorPage, { minorsdateofbirthandstatus_date_1: { day: "15", month: "12", year: "2026" } });

    expect(result.errors).toEqual([{ text: "Future", href: anchor }]);
  });

  it("should accept a date of birth of today, as the api does", () => {
    const result = validatePage(minorPage, { minorsdateofbirthandstatus_date_1: { day: "14", month: "12", year: "2026" } });

    expect(result.valid).toBe(true);
  });

  it("should still accept today on an adult past-date field, which the minor's rule must not change", () => {
    const adultPage = page([{ name: "dateofbirth_date_1", type: "date", required: true, legend: "Date of birth", mustBePast: true }]);

    const result = validatePage(adultPage, { dateofbirth_date_1: { day: "14", month: "12", year: "2026" } });

    expect(result.valid).toBe(true);
  });

  describe("on a summer evening, when London has reached the next day and UTC has not", () => {
    const adultPage = page([{ name: "dateofbirth_date_1", type: "date", required: true, legend: "Date of birth", mustBePast: true }]);

    beforeEach(() => {
      vi.setSystemTime(new Date("2026-07-14T23:30:00Z"));
    });

    it("should still refuse the adult's date of the London day as in the future, as before", () => {
      const result = validatePage(adultPage, { dateofbirth_date_1: { day: "15", month: "7", year: "2026" } });

      expect(result.valid).toBe(false);
    });

    it("should accept the minor's date of the London day, as the api does", () => {
      const result = validatePage(minorPage, { minorsdateofbirthandstatus_date_1: { day: "15", month: "7", year: "2026" } });

      expect(result.valid).toBe(true);
    });

    it("should refuse the minor's date of the day after the London day", () => {
      const result = validatePage(minorPage, { minorsdateofbirthandstatus_date_1: { day: "16", month: "7", year: "2026" } });

      expect(result.errors).toEqual([{ text: "Future", href: anchor }]);
    });
  });

  it("should accept a subject who is 17 years and 364 days old", () => {
    const result = validatePage(minorPage, { minorsdateofbirthandstatus_date_1: { day: "15", month: "12", year: "2008" } });

    expect(result.valid).toBe(true);
  });

  it("should fall back to the English sentence when the copy carries no tooOld", () => {
    const bare = page([{ name: "minorsdateofbirthandstatus_date_1", type: "date", required: true, youngerThanYears: 18 }]);

    const result = validatePage(bare, { minorsdateofbirthandstatus_date_1: { day: "1", month: "1", year: "1990" } });

    expect(result.errors).toEqual([{ text: "The date makes the person too old", href: anchor }]);
  });

  it("should not apply an age limit when the field has no youngerThanYears", () => {
    const adultPage = page([{ name: "dateofbirth_date_1", type: "date", required: true }]);

    const result = validatePage(adultPage, { dateofbirth_date_1: { day: "1", month: "1", year: "1950" } });

    expect(result.valid).toBe(true);
  });
});
