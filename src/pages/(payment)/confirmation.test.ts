import type { JourneyState } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./confirmation.js";

describe("confirmation page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should show the reference the api allocated when it submitted the application", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render)).toMatchObject({
      title: "Application complete",
      referenceLabel: "Your reference number",
      reference: "KBDP2026-000123",
      keepReference: "Keep a note of your reference number. You will need it if you contact us about your application."
    });
  });

  it("should display a reference in the KBDP{year}-{serial} format", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).reference).toMatch(/^KBDP\d{4}-\d+$/);
  });

  it("should say what happens next and where the applicant will be contacted", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render)).toMatchObject({
      received: "We have received your application and your payment.",
      whatNext: "What happens next",
      checking: "We will check your application.",
      contactSentence: "If we need any more information, we will contact you at applicant@example.com."
    });
  });

  it("should leave the contact sentence out when no correspondence email was given", async () => {
    const { req, res, render } = context({ ...paid(), answers: {} });

    await GET(req, res, vi.fn());

    expect(model(render).contactSentence).toBeNull();
  });

  it("should send a draft not yet submitted to the return route, which settles where it belongs", async () => {
    // Pay comes before submit, so a paid draft without a reference has not been submitted yet.
    const { req, res, render, redirect } = context({ ...paid(), reference: undefined });

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/payment-return");
    expect(render).not.toHaveBeenCalled();
  });

  it("should send a session with nothing on it to the return route too, rather than confirm nothing", async () => {
    const { req, res, render, redirect } = context({ answers: {}, visited: [] });

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/payment-return");
    expect(render).not.toHaveBeenCalled();
  });

  it("should write nothing about the payment to the session", async () => {
    const state = paid();
    const { req, res } = context(state);

    await GET(req, res, vi.fn());

    expect(state).toEqual(paid());
  });

  it("should render Welsh copy when the locale is cy", async () => {
    const { req, res, render } = context(paid(), { locale: "cy" });

    await GET(req, res, vi.fn());

    expect(model(render)).toMatchObject({
      title: "Cais wedi'i gwblhau",
      referenceLabel: "Eich cyfeirnod",
      contactSentence: "Os bydd angen mwy o wybodaeth arnom, byddwn yn cysylltu â chi ar applicant@example.com."
    });
  });
});

function context(state: JourneyState = paid(), locals: Record<string, unknown> = {}) {
  const render = vi.fn();
  const redirect = vi.fn();
  const req = { session: { deedPollJourney: state }, query: {} } as unknown as Request;
  const res = { render, redirect, locals } as unknown as Response;
  return { req, res, render, redirect };
}

/** The view model handed to Nunjucks by the most recent render. */
function model(render: ReturnType<typeof vi.fn>): ViewModel {
  return render.mock.calls.at(-1)?.[1] as ViewModel;
}

interface ViewModel {
  title: string;
  referenceLabel: string;
  reference: string;
  received: string;
  keepReference: string;
  whatNext: string;
  checking: string;
  contactSentence: string | null;
}

/** A journey whose application has been paid for and submitted. */
function paid(): JourneyState {
  return {
    answers: { submittersemailaddress_email_1: "applicant@example.com" },
    visited: [],
    applicationId: "app-1",
    reference: "KBDP2026-000123"
  };
}
