/**
 * The adapter. Nothing else.
 *
 * `./api/wire.js` is deliberately NOT re-exported: the snake_case wire shape is an implementation
 * detail, and re-exporting it would let a page reach past the adapter for a raw response, which is
 * the coupling decision 2 of docs/plans/01-walking-skeleton.md exists to prevent.
 *
 * `./mock/` is not re-exported either, for a plainer reason: the application imports this index, so an
 * in-memory API — with its `/__mock/scenario` switch and its stand-in card page — would be reachable
 * inside the deployed artifact. The mock's own consumers (`src/mock/main.ts`, and the tests) reach it by
 * relative path, and `yarn mock:api` runs it directly, so nothing needs it here.
 */
export * from "./api/client.js";
