import { JOURNEY_START_PATH } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET } from "./index.js";

describe("service entry point", () => {
  it("should send applicants from the GOV.UK Start now link to the first journey question", () => {
    const redirect = vi.fn();

    GET({} as Request, { redirect } as unknown as Response, vi.fn());

    expect(redirect).toHaveBeenCalledOnce();
    expect(redirect).toHaveBeenCalledWith(JOURNEY_START_PATH);
  });
});
