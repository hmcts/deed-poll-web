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

  it("should follow the branch the answers chose", () => {
    const adult = nextUnansweredPath({ journeytype_radios_1: "Adult" }, []);
    const minor = nextUnansweredPath({ journeytype_radios_1: "Minor" }, []);

    expect(adult).not.toBe(minor);
  });
});
