import { describe, expect, it } from "vitest";
import { safeReturnTo } from "./return-to.js";

describe("safeReturnTo", () => {
  it.each(["/journeytype", "/journeytype?lng=cy", "/check-answers#section"])("should keep the same-site path %s", (value) => {
    expect(safeReturnTo(value)).toBe(value);
  });

  it.each([
    ["an absolute URL", "https://evil.example/"],
    ["a protocol-relative URL", "//evil.example"],
    ["a backslash authority", "/\\evil.example"],
    ["a tab a browser would strip", "/\t/evil.example"],
    ["a relative path", "journeytype"],
    ["nothing", undefined],
    ["an array from a repeated parameter", ["/a", "/b"]]
  ])("should fall back to the start for %s", (_case, value) => {
    expect(safeReturnTo(value)).toBe("/");
  });
});
