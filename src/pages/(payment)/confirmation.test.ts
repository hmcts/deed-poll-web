import type { JourneyState } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { paymentOutcome } from "../../payment/payment-status.js";
import { applicationReference } from "../../submission/application-reference.js";
import { GET } from "./confirmation.js";

vi.mock("../../payment/payment-status.js", () => ({ paymentOutcome: vi.fn() }));
vi.mock("../../submission/application-reference.js", () => ({ applicationReference: vi.fn() }));

describe("confirmation page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(paymentOutcome).mockResolvedValue("paid");
    vi.mocked(applicationReference).mockResolvedValue("KBDP2026-000123");
  });

  it("should show the reference in the panel when the API says the application is paid", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render)).toMatchObject({
      title: "Application complete",
      referenceLabel: "Your reference number",
      reference: "KBDP2026-000123",
      missingReference: null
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

  it("should explain the absence rather than show an empty panel when no reference can be read", async () => {
    vi.mocked(applicationReference).mockResolvedValue(null);
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render)).toMatchObject({
      reference: null,
      missingReference: "We cannot show your reference number at the moment. Your application and your payment have still been received.",
      // Nothing to keep a note of, so the sentence telling the applicant to keep it is dropped too.
      keepReference: null
    });
  });

  it("should not confirm an application whose payment was not taken", async () => {
    vi.mocked(paymentOutcome).mockResolvedValue("not-paid");
    const { req, res, render, redirect } = context();

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/payment-failed");
    expect(render).not.toHaveBeenCalled();
  });

  it("should not confirm a payment nobody has an answer for yet", async () => {
    vi.mocked(paymentOutcome).mockResolvedValue("checking");
    const { req, res, render, redirect } = context();

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/payment-pending");
    expect(render).not.toHaveBeenCalled();
  });

  it("should send an applicant with nothing submitted back to the summary", async () => {
    vi.mocked(paymentOutcome).mockResolvedValue("no-application");
    const { req, res, render, redirect } = context({ answers: {}, visited: [] });

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/check-answers");
    expect(render).not.toHaveBeenCalled();
  });

  it("should ask the API again on every visit, so a bookmarked confirmation cannot vouch for a payment", async () => {
    const { req, res } = context();

    await GET(req, res, vi.fn());
    await GET(req, res, vi.fn());

    expect(paymentOutcome).toHaveBeenCalledTimes(2);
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
  reference: string | null;
  missingReference: string | null;
  received: string;
  keepReference: string | null;
  whatNext: string;
  checking: string;
  contactSentence: string | null;
}

/** A journey whose application has been submitted and paid for. */
function paid(): JourneyState {
  return {
    answers: { submittersemailaddress_email_1: "applicant@example.com" },
    visited: [],
    applicationId: "app-1",
    reference: "KBDP2026-000123"
  };
}
