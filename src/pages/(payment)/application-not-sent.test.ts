import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET } from "./application-not-sent.js";

describe("application not sent page", () => {
  it("should say the application was not sent, not to pay again, and how to contact the service", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(render).toHaveBeenCalledWith("application-not-sent", {
      title: "Your application has not been sent",
      body: "This service cannot receive documents online yet, so we have not sent your application.",
      doNotPayAgain: "If you have paid, do not pay again. Contact us and give the date you paid.",
      sendMessage: "Send us a message",
      telephone: "Telephone"
    });
  });

  it("should render the Welsh copy it has when the locale is cy", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    expect(render).toHaveBeenCalledWith("application-not-sent", expect.objectContaining({ sendMessage: "Anfonwch neges atom", telephone: "Ffôn" }));
  });
});

function context(locals: Record<string, unknown> = {}) {
  const render = vi.fn();
  const req = { session: {}, query: {} } as unknown as Request;
  const res = { render, redirect: vi.fn(), locals } as unknown as Response;
  return { req, res, render };
}
