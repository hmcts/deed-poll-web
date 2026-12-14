import { vi } from "vitest";

// Every page test drives a handler with a bare fake session, and none of them is about where answers are kept. With the
// draft round trip stood in for, the answers simply stay on that session between calls. `draft-session.test.ts` and
// `journey-page.test.ts` exercise the real thing, or script the outcomes.
vi.mock("./draft-session.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./draft-session.js")>()),
  openDraft: vi.fn(async () => ({ ok: true })),
  openDraftUploads: vi.fn(async () => ({ ok: true })),
  saveDraftPage: vi.fn(async () => ({ ok: true }))
}));
