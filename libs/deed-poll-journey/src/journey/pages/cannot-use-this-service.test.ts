import { describe, expect, it } from "vitest";
import { pageForId } from "../page-registry.js";
import { cannotusethisservice } from "./cannot-use-this-service.js";

const PAGE = pageForId("cannot-use-this-service");

describe("cannotusethisservice", () => {
  it("should be registered at the slug the harness probes for the outcome (MIN-9)", () => {
    expect(PAGE.path).toBe("/cannot-use-this-service");
  });

  it("should ask nothing", () => {
    expect(PAGE.fields).toEqual([]);
  });

  it("should still let the applicant continue, because the mapping is unvalidated", () => {
    expect(cannotusethisservice.next({})).toBe("/citizenshipsection");
  });
});
