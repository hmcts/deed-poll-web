import type { Session } from "express-session";
import { describe, expect, it } from "vitest";
import { applyAnswers, emptyJourney, ensureJourneyId, getAnswer, getJourney, markVisited, readPostedAnswers, setApplicationId } from "./answer-store.js";

const fakeSession = (): Session => ({}) as unknown as Session;

describe("getJourney", () => {
  it("should create an empty journey under a single namespaced session key when none exists", () => {
    const session = fakeSession();

    const state = getJourney(session);

    expect(state).toEqual({ id: expect.any(String), answers: {}, visited: [] });
    expect(Object.keys(session)).toEqual(["deedPollJourney"]);
  });

  it("should give a new journey an id, so the double-submit latch has one before the first submission", () => {
    const first = getJourney(fakeSession()).id;
    const second = getJourney(fakeSession()).id;

    expect(first).toEqual(expect.any(String));
    // Per journey, not per process: two journeys must not share a latch key.
    expect(second).not.toBe(first);
  });

  it("should return the same live state on a second call so answers accumulate", () => {
    const session = fakeSession();

    getJourney(session).answers.ajnewname_text_1 = "Ada";

    expect(getJourney(session).answers).toEqual({ ajnewname_text_1: "Ada" });
  });
});

describe("ensureJourneyId", () => {
  it("should mint an id on first use and return the same id afterwards", () => {
    const state = emptyJourney();

    const first = ensureJourneyId(state);
    const second = ensureJourneyId(state);

    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(second).toBe(first);
  });
});

describe("setApplicationId", () => {
  const HANDED_OVER = { applicationId: "d-1", at: 1_000 };

  it("should drop the payment hand-over marker when the journey moves to another draft", () => {
    const state = { ...emptyJourney(), applicationId: "d-1", paymentHandedOver: HANDED_OVER };

    setApplicationId(state, "d-2");

    expect(state.applicationId).toBe("d-2");
    expect(state).not.toHaveProperty("paymentHandedOver");
  });

  it("should drop the marker and the id when the draft is forgotten", () => {
    const state = { ...emptyJourney(), applicationId: "d-1", paymentHandedOver: HANDED_OVER };

    setApplicationId(state, undefined);

    expect(state).not.toHaveProperty("applicationId");
    expect(state).not.toHaveProperty("paymentHandedOver");
  });

  it("should drop a marker left with no draft when a draft is set", () => {
    const state = { ...emptyJourney(), paymentHandedOver: HANDED_OVER };

    setApplicationId(state, "d-1");

    expect(state).not.toHaveProperty("paymentHandedOver");
  });

  it("should keep the marker when the id is set to the draft it already describes", () => {
    const state = { ...emptyJourney(), applicationId: "d-1", paymentHandedOver: HANDED_OVER };

    setApplicationId(state, "d-1");

    expect(state.paymentHandedOver).toEqual(HANDED_OVER);
  });
});

describe("readPostedAnswers", () => {
  it("should drop nested objects and arrays instead of storing their stringification", () => {
    const body = { text: { nested: { value: "injected" } }, list: [{ value: "injected" }, " valid "], date: { day: ["1"], month: " 2 ", year: "1990" } };
    expect(readPostedAnswers(body, ["text", "list", "date"])).toEqual({ list: ["valid"], date: { month: "2", year: "1990" } });
  });

  it("should trim the control characters deed-poll-api's trim removes when an answer is only those", () => {
    expect(readPostedAnswers({ text: "\u001c", other: "\u0001 kept \u001f" }, ["text", "other"])).toEqual({ other: "kept" });
  });

  it("should retain primitive posted values as trimmed strings", () => {
    expect(readPostedAnswers({ count: 2, enabled: false, text: " value " }, ["count", "enabled", "text"])).toEqual({
      count: "2",
      enabled: "false",
      text: "value"
    });
  });

  it("should read no answers from a request with no body at all", () => {
    // Express's urlencoded parser leaves `req.body` UNSET, not empty, for a request with no
    // content-type. Reading through it threw, so every journey page answered such a POST with a 500
    // rather than its own "you have not answered this" error page.
    expect(readPostedAnswers(undefined, ["ajnewname_text_1"])).toEqual({});
  });

  it("should read the nested answers envelope express produces for answers[field]", () => {
    const body = { answers: { ajnewname_text_1: "Ada", ajnewname_text_3: "Lovelace" } };

    const answers = readPostedAnswers(body, ["ajnewname_text_1", "ajnewname_text_3"]);

    expect(answers).toEqual({ ajnewname_text_1: "Ada", ajnewname_text_3: "Lovelace" });
  });

  it("should read the flat answers[field] key when the parser does not nest", () => {
    const body = { "answers[ajnewname_text_1]": "Ada" };

    const answers = readPostedAnswers(body, ["ajnewname_text_1"]);

    expect(answers).toEqual({ ajnewname_text_1: "Ada" });
  });

  it("should read a bare field name", () => {
    const answers = readPostedAnswers({ ajnewname_text_1: "Ada" }, ["ajnewname_text_1"]);

    expect(answers).toEqual({ ajnewname_text_1: "Ada" });
  });

  it("should ignore fields the page does not offer", () => {
    const body = { answers: { ajnewname_text_1: "Ada", something_else: "injected" } };

    const answers = readPostedAnswers(body, ["ajnewname_text_1"]);

    expect(answers).toEqual({ ajnewname_text_1: "Ada" });
  });

  it("should drop empty and whitespace-only values so a blank field counts as unanswered", () => {
    const body = { answers: { ajnewname_text_1: "  Ada  ", ajnewname_text_2: "   ", ajnewname_text_3: "" } };

    const answers = readPostedAnswers(body, ["ajnewname_text_1", "ajnewname_text_2", "ajnewname_text_3"]);

    expect(answers).toEqual({ ajnewname_text_1: "Ada" });
  });

  it("should keep the part keys of a composite rather than flattening them", () => {
    const body = { answers: { applicantsaddress_address_1: { address_line_one: "1 High Street", city: "Leeds", postcode: " LS1 1AA ", county: "" } } };

    const answers = readPostedAnswers(body, ["applicantsaddress_address_1"]);

    expect(answers).toEqual({ applicantsaddress_address_1: { address_line_one: "1 High Street", city: "Leeds", postcode: "LS1 1AA" } });
  });

  it("should keep every value of a repeated field so a multi-valued scalar can be rejected later", () => {
    const body = { answers: { journeytype_radios_1: ["Adult", "Minor"] } };

    const answers = readPostedAnswers(body, ["journeytype_radios_1"]);

    expect(answers).toEqual({ journeytype_radios_1: ["Adult", "Minor"] });
  });
});

describe("applyAnswers", () => {
  it("should delete an answer the page offered and the applicant left blank", () => {
    const state = emptyJourney();
    state.answers = { ajnewname_text_1: "Ada", ajnewname_text_2: "Byron", ajnewname_text_3: "Lovelace" };

    applyAnswers(state, { ajnewname_text_1: "Ada", ajnewname_text_3: "Lovelace" }, ["ajnewname_text_1", "ajnewname_text_2", "ajnewname_text_3"]);

    expect(state.answers).toEqual({ ajnewname_text_1: "Ada", ajnewname_text_3: "Lovelace" });
  });

  it("should leave answers belonging to other pages untouched", () => {
    const state = emptyJourney();
    state.answers = { journeytype_radios_1: "Adult", ajnewname_text_1: "Ada" };

    applyAnswers(state, {}, ["ajnewname_text_1"]);

    expect(state.answers).toEqual({ journeytype_radios_1: "Adult" });
  });

  it("should keep an unsubmitted draft's id, because the draft is saved page by page", () => {
    const state = emptyJourney();
    state.applicationId = "app-1";

    applyAnswers(state, { ajnewname_text_1: "Alexander" }, ["ajnewname_text_1"]);

    expect(state.applicationId).toBe("app-1");
  });

  it("should keep a SUBMITTED application's id, which the fee and the payment belong to", () => {
    const state = emptyJourney();
    state.applicationId = "app-1";
    state.reference = "KBDP2026-000123";

    applyAnswers(state, { ajnewname_text_1: "Alexander" }, ["ajnewname_text_1"]);

    expect(state.applicationId).toBe("app-1");
  });
});

describe("markVisited", () => {
  it("should record each path once, preserving the order they were first reached in", () => {
    const state = emptyJourney();

    markVisited(state, "/journeytype");
    markVisited(state, "/ajyourself");
    markVisited(state, "/journeytype");

    expect(state.visited).toEqual(["/journeytype", "/ajyourself"]);
  });
});

describe("getAnswer", () => {
  it("should return an empty string rather than undefined for an unanswered field", () => {
    expect(getAnswer(emptyJourney(), "missing")).toBe("");
  });

  it("should read a scalar, and the first value of a field answered more than once", () => {
    const state = emptyJourney();
    state.answers = { journeytype_radios_1: "Adult", documents_checkboxes_1: ["Birth certificate", "Passport"] };

    expect(getAnswer(state, "journeytype_radios_1")).toBe("Adult");
    expect(getAnswer(state, "documents_checkboxes_1")).toBe("Birth certificate");
  });

  it("should return an empty string for a composite, which has no single value to read", () => {
    const state = emptyJourney();
    state.answers = { applicantsaddress_address_1: { postcode: "LS1 1AA" } };

    expect(getAnswer(state, "applicantsaddress_address_1")).toBe("");
  });
});
