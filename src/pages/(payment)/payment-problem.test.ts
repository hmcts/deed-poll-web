import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET } from "./payment-problem.js";

describe("payment problem page", () => {
  it("should tell the citizen not to pay again and to contact the service with the date they paid", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(render).toHaveBeenCalledWith("payment-problem", {
      title: "Sorry, there is a problem with your application",
      body: "Do not pay again. Contact us and give the date you paid.",
      sendMessage: "Send us a message",
      telephone: "Telephone"
    });
  });

  it("should render Welsh copy when the locale is cy", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    expect(render).toHaveBeenCalledWith(
      "payment-problem",
      expect.objectContaining({
        title: "Mae'n ddrwg gennym, mae problem gyda'ch cais",
        body: "Peidiwch â thalu eto. Cysylltwch â ni a rhowch y dyddiad y gwnaethoch dalu."
      })
    );
  });
});

function context(locals: Record<string, unknown> = {}) {
  const render = vi.fn();
  const req = { session: {}, query: {} } as unknown as Request;
  const res = { render, redirect: vi.fn(), locals } as unknown as Response;
  return { req, res, render };
}
