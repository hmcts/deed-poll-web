import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Request, Response } from "express";
import nunjucks from "nunjucks";
import { describe, expect, it, vi } from "vitest";
import { GET } from "./apply-as-an-adult.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));

const GOVUK_FRONTEND = path.join(fileURLToPath(import.meta.resolve("govuk-frontend")), "..", "..");

const VIEW_PATHS = [GOVUK_FRONTEND, HERE, path.join(HERE, "../(components)"), path.join(HERE, "../../../libs/express-govuk-starter/src/govuk-frontend/views")];

describe("apply-as-an-adult page", () => {
  it("should say why a married minor must make an adult application, and that starting one deletes the answers", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(render).toHaveBeenCalledWith("apply-as-an-adult", {
      title: "You need to make an adult application",
      reason:
        "Because the minor is, or has been, married or in a civil partnership, their name cannot be changed with a minor application. You need to make an adult application instead.",
      warning: "Starting an adult application deletes the answers you have given so far. You will need to answer the questions again.",
      action: "Start an adult application",
      backLink: "/minorsmaritalstatus",
      startAgainPath: "/start-again"
    });
  });

  it("should render the Welsh copy, mirroring the English, when the locale is cy", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    expect(Object.keys(render.mock.calls[0][1])).toEqual(["title", "reason", "warning", "action", "backLink", "startAgainPath"]);
  });

  it("should post to /start-again with the CSRF field and without the keep-draft field, so the draft is deleted", () => {
    const html = renderTemplate();

    expect(html.match(/<form[^>]*method="post"/gi)).toHaveLength(1);
    expect(html).toContain('action="/start-again"');
    expect(html).toContain('name="_csrf"');
    expect(html).not.toContain("_keepDraft");
    expect(html).toContain("Start an adult application");
  });

  it("should back-link to the minor's marital status and carry one h1", () => {
    const html = renderTemplate();

    expect(html).toContain('href="/minorsmaritalstatus" class="govuk-back-link"');
    expect(html.match(/<h1[\s>]/gi)).toHaveLength(1);
  });
});

function renderTemplate(): string {
  const env = nunjucks.configure(VIEW_PATHS, { autoescape: true });
  const { req, res, render } = context();
  GET(req, res, vi.fn());
  return env.render("apply-as-an-adult.njk", { ...render.mock.calls[0][1], back: "Back", csrfToken: "token" });
}

function context(locals: Record<string, unknown> = {}) {
  const render = vi.fn();
  const req = { session: {} } as unknown as Request;
  const res = { render, locals } as unknown as Response;
  return { req, res, render };
}
