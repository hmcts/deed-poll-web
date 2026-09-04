/**
 * The adapter, and the mock that stands in for the API it talks to.
 *
 * `./api/wire.js` is deliberately NOT re-exported: the snake_case wire shape is an implementation
 * detail, and re-exporting it would let a page reach past the adapter for a raw response, which is
 * the coupling decision 2 of docs/plans/01-walking-skeleton.md exists to prevent.
 */
export * from "./api/client.js";
export * from "./mock/fixtures.js";
export * from "./mock/server.js";
