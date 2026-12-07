import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./privacy-policy.js";

describe("privacy-policy page", () => {
  let req: Partial<Request>;
  let res: Partial<Response>;

  beforeEach(() => {
    req = {};
    res = {
      render: vi.fn()
    };
  });

  describe("GET", () => {
    it("should render privacy-policy template", () => {
      GET(req as Request, res as Response);

      expect(res.render).toHaveBeenCalledWith(
        "privacy-policy",
        expect.objectContaining({
          en: expect.objectContaining({
            title: "Privacy policy"
          }),
          cy: expect.objectContaining({
            title: "Polisi preifatrwydd"
          })
        })
      );
    });

    it("should say how long a saved application is kept in both languages", () => {
      GET(req as Request, res as Response);

      const model = vi.mocked(res.render as never).mock.calls[0][1] as {
        en: { sections: { storingData: { content: string[] } } };
        cy: { sections: { storingData: { content: string[] } } };
      };
      expect(model.en.sections.storingData.content.join(" ")).toContain("30 days");
      expect(model.en.sections.storingData.content.join(" ")).toContain("90 days");
      expect(model.cy.sections.storingData.content).toHaveLength(model.en.sections.storingData.content.length);
    });

    it("should call render exactly once", () => {
      GET(req as Request, res as Response);

      expect(res.render).toHaveBeenCalledTimes(1);
    });
  });
});
