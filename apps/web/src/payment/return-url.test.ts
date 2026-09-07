import type { Request } from "express";
import { afterEach, describe, expect, it } from "vitest";
import { paymentReturnUrl } from "./return-url.js";

describe("paymentReturnUrl", () => {
  afterEach(() => {
    delete process.env.WEB_PUBLIC_URL;
  });

  it("should build an absolute URL from the request, because the applicant is on a third-party page", () => {
    expect(paymentReturnUrl(request("https", "deed-poll.test"))).toBe("https://deed-poll.test/payment-return");
  });

  it("should use the configured public URL when one is set, trailing slash and all", () => {
    process.env.WEB_PUBLIC_URL = "https://name-change.service.gov.uk/";

    expect(paymentReturnUrl(request("http", "internal:3000"))).toBe("https://name-change.service.gov.uk/payment-return");
  });

  it("should carry no reference, amount or status, so there is nothing in it to tamper with", () => {
    const url = new URL(paymentReturnUrl(request("https", "deed-poll.test")));

    expect(url.search).toBe("");
    expect(url.pathname).toBe("/payment-return");
  });
});

function request(protocol: string, host: string): Request {
  return { protocol, get: (header: string) => (header === "host" ? host : undefined) } as unknown as Request;
}
