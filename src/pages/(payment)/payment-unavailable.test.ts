import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET } from "./payment-unavailable.js";

describe("payments unavailable page", () => {
  it("should say the citizen cannot pay now, and that their answers are saved", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(render).toHaveBeenCalledWith("payment-unavailable", {
      title: "Sorry, you cannot pay at the moment",
      body: "Your answers are saved. Try again later."
    });
  });

  it("should render Welsh copy when the locale is cy", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    expect(render).toHaveBeenCalledWith("payment-unavailable", {
      title: "Mae'n ddrwg gennym, ni allwch dalu ar hyn o bryd",
      body: "Mae eich atebion wedi'u cadw. Rhowch gynnig arall arni yn nes ymlaen."
    });
  });
});

function context(locals: Record<string, unknown> = {}) {
  const render = vi.fn();
  const req = { session: {}, query: {} } as unknown as Request;
  const res = { render, redirect: vi.fn(), locals } as unknown as Response;
  return { req, res, render };
}
