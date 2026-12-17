import type { Response } from "express";
import { describe, expect, it } from "vitest";
import { sectionCaption } from "./section-caption.js";

describe("sectionCaption", () => {
  it("should name the section and the total when the page is in one", () => {
    const res = { locals: {} } as unknown as Response;

    const caption = sectionCaption(2, res);

    expect(caption).toBe("Section 2 of 6: Names");
  });

  it("should give every section its own name", () => {
    const res = { locals: {} } as unknown as Response;

    const captions = ([1, 2, 3, 4, 5, 6] as const).map((section) => sectionCaption(section, res));

    expect(captions).toEqual([
      "Section 1 of 6: About the application",
      "Section 2 of 6: Names",
      "Section 3 of 6: Applicant's details",
      "Section 4 of 6: Nationality",
      "Section 5 of 6: Supporting documents and declaration",
      "Section 6 of 6: Contact details"
    ]);
  });

  it("should render the English placeholder when the locale is cy, until the Welsh is provided", () => {
    const res = { locals: { locale: "cy" } } as unknown as Response;

    const caption = sectionCaption(6, res);

    expect(caption).toBe("Section 6 of 6: Contact details");
  });

  it("should give no caption when the page is outside every section", () => {
    const res = { locals: {} } as unknown as Response;

    const caption = sectionCaption(null, res);

    expect(caption).toBeUndefined();
  });
});
