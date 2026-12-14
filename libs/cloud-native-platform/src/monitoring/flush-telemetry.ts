import appInsights from "applicationinsights";

// The default import, not `import * as`: the package is CommonJS and sets `defaultClient` inside `setup()`, after an ES
// namespace has already copied its exports, so the namespace copy stays undefined.

/**
 * Sends whatever telemetry is still batched. A process about to exit on a fault calls this first: App Insights batches
 * its exception and console records, and `process.exit` drops the batch, so without it the fault that restarts the pod
 * never reaches App Insights. Resolves at once when monitoring is disabled.
 */
export async function flushTelemetry(): Promise<void> {
  await appInsights.defaultClient?.flush();
}
