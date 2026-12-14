import { BasicTracerProvider, InMemorySpanExporter, SimpleSpanProcessor } from "@opentelemetry/sdk-trace-base";
import { afterEach, describe, expect, it } from "vitest";
import { queryRedactingSpanProcessor } from "./query-redacting-span-processor.js";

// SpanKind's values, so the test needs no direct dependency on @opentelemetry/api.
const SERVER = 1;
const CLIENT = 2;

/**
 * A real tracer provider and exporter, so what is asserted is what would be exported to App Insights, not what a
 * mock was told. The redacting processor runs first, as `setAzureMonitorOptions` places it ahead of the exporter.
 */
describe("queryRedactingSpanProcessor", () => {
  const exporter = new InMemorySpanExporter();
  const provider = new BasicTracerProvider({
    spanProcessors: [queryRedactingSpanProcessor, new SimpleSpanProcessor(exporter)]
  });
  const tracer = provider.getTracer("test");

  afterEach(() => exporter.reset());

  it("should export no URL attribute carrying the OAuth code on a server span, under either HTTP convention", () => {
    tracer
      .startSpan("GET", {
        kind: SERVER,
        attributes: {
          "http.url": "http://web.test/oauth2/callback?code=secret-code&state=secret-state",
          "url.full": "http://web.test/oauth2/callback?code=secret-code&state=secret-state",
          "http.target": "/oauth2/callback?code=secret-code&state=secret-state",
          "url.query": "code=secret-code&state=secret-state"
        }
      })
      .end();

    const [span] = exporter.getFinishedSpans();
    expect(span.attributes).toEqual({
      "http.url": "http://web.test/oauth2/callback?REDACTED",
      "url.full": "http://web.test/oauth2/callback?REDACTED",
      "http.target": "/oauth2/callback?REDACTED",
      "url.query": "REDACTED"
    });
    expect(JSON.stringify(span.attributes)).not.toContain("secret");
  });

  it("should export no query string on a client (dependency) span", () => {
    tracer
      .startSpan("POST", {
        kind: CLIENT,
        attributes: {
          "url.full": "https://idam.test/o/token?code=secret-code",
          "url.query": "code=secret-code"
        }
      })
      .end();

    const [span] = exporter.getFinishedSpans();
    expect(span.attributes).toEqual({ "url.full": "https://idam.test/o/token?REDACTED", "url.query": "REDACTED" });
  });

  it("should leave a span without URL attributes as it was", () => {
    tracer.startSpan("SELECT", { attributes: { "db.system": "redis" } }).end();

    expect(exporter.getFinishedSpans()[0].attributes).toEqual({ "db.system": "redis" });
  });

  it("should leave a URL without a query as it was", () => {
    tracer.startSpan("GET", { kind: CLIENT, attributes: { "url.full": "http://deed-poll-api.test/citizen/applications" } }).end();

    expect(exporter.getFinishedSpans()[0].attributes["url.full"]).toBe("http://deed-poll-api.test/citizen/applications");
  });
});
