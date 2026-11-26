import { describe, expect, it } from "vitest";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { citizenshipsection } from "./citizenshipsection.js";

const PAGE = pageForId("citizenshipsection");

describe("citizenshipsection", () => {
  it("should be registered at its slug", () => {
    expect(PAGE.path).toBe("/citizenshipsection");
  });

  it("should ask nothing — it reports back what the service worked out (NAT-2)", () => {
    expect(PAGE.fields).toEqual([]);
  });

  it("should not block an applicant whose section could not be determined (NAT-6)", () => {
    expect(validatePage(PAGE, {}).valid).toBe(true);
  });

  it("should send an adult applicant to the adult supporting-documents page", () => {
    expect(citizenshipsection.next({ journeytype_radios_1: "Adult" })).toBe("/ajuploadsupportinginfo");
  });

  it("should send a minor application through its extra declaration first", () => {
    expect(citizenshipsection.next({ journeytype_radios_1: "Minor" })).toBe("/onbehalfofminordeclaration");
  });
});
