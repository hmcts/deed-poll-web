import { createDraft } from "@hmcts/deed-poll-api-client";
import { getJourney } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { POST } from "./journeytype.js";

vi.mock("@hmcts/deed-poll-api-client");
// The real draft save, against the mocked adapter: the first page of a new application is where the api creates it.
vi.unmock("../../journey/draft-session.js");

describe("journeytype, the first page of a new application, when the citizen already has three in progress", () => {
  it("should send the citizen to Your applications with the limit's error, and open no draft", async () => {
    vi.mocked(createDraft).mockResolvedValue({
      ok: false,
      error: { kind: "conflict", status: 409, code: "TOO_MANY_DRAFTS", message: "Too many saved applications" }
    });
    const render = vi.fn();
    const redirect = vi.fn();
    const session = { citizenSignIn: { citizen: { uid: "u", accessToken: "citizen-access-token" } } };
    const req = { session, body: { answers: { journeytype_radios_1: "Adult" } }, query: {} } as unknown as Request;
    const res = { render, redirect, locals: {} } as unknown as Response;

    await POST(req, res, vi.fn());

    expect(createDraft).toHaveBeenCalledTimes(1);
    expect(redirect).toHaveBeenCalledWith(303, "/applications?notStarted=too-many-drafts");
    expect(render).not.toHaveBeenCalled();
    expect(getJourney(req.session).applicationId).toBeUndefined();
  });
});
