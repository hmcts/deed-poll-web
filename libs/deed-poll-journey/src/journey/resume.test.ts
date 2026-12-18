import { describe, expect, it } from "vitest";
import { nextUnansweredPath } from "./resume.js";

describe("nextUnansweredPath", () => {
  it("should start at the first page when nothing is answered", () => {
    const result = nextUnansweredPath({}, []);

    expect(result).toBe("/journeytype");
  });

  it("should land on the page after the last answered one on the route the answers describe", () => {
    const result = nextUnansweredPath({ journeytype_radios_1: "Adult" }, ["/journeytype"]);

    expect(result).toBe("/ajyourself");
  });

  it("should land on a page whose required answer is missing, whatever else the draft holds for it", () => {
    const answers = { journeytype_radios_1: "Adult", ajyourself_radios_1: "Yes, I am changing my own name", ajnewname_text_2: "Ada" };

    const result = nextUnansweredPath(answers, ["/journeytype", "/ajyourself"]);

    expect(result).toBe("/ajnewname");
  });

  it("should follow the branch the answers chose", () => {
    const adult = nextUnansweredPath({ journeytype_radios_1: "Adult" }, []);
    const minor = nextUnansweredPath({ journeytype_radios_1: "Minor" }, []);

    expect(adult).not.toBe(minor);
  });

  it("should land on the adult-application exit when a married minor's draft is resumed", () => {
    const answers = {
      journeytype_radios_1: "Minor",
      parentsdetails_text_5: "Jo",
      parentsdetails_text_4: "Parent",
      parentsdetails_text_2: "Mother",
      parentsdetails_address_1: { address_line_one: "1 Example Street", city: "Exampleton", postcode: "AA1 1AA", country: "United Kingdom" },
      parentsdetails_radios_1: "No",
      minorsnewname_text_1: "Ada",
      minorsnewname_text_3: "Sample",
      minorsoldname_text_1: "Augusta",
      minorsoldname_text_3: "Byron",
      minorsmaritalstatus_radios_1: "Yes"
    };

    const result = nextUnansweredPath(answers, []);

    expect(result).toBe("/apply-as-an-adult");
  });
});
