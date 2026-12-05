import { JOURNEY_START_PATH } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET } from "./index.js";

describe("service entry point", () => {
  it("should send a visitor from GOV.UK's Start now to the eligibility check", () => {
    const redirect = vi.fn();

    GET({ session: {} } as unknown as Request, { redirect } as unknown as Response, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/eligibility");
  });

  it("should send a citizen who is already signed in on to the first question", () => {
    const redirect = vi.fn();

    GET({ session: { citizenSignIn: { citizen: { uid: "u" } } } } as unknown as Request, { redirect } as unknown as Response, vi.fn());

    expect(redirect).toHaveBeenCalledWith(JOURNEY_START_PATH);
  });
});
