import { describe, expect, it } from "vitest";
import { redisClientOptions } from "./redis-client.js";

const { reconnectStrategy } = redisClientOptions("redis://example:6379").socket;

describe("redisClientOptions", () => {
  it("should refuse commands at once during an outage rather than queue them", () => {
    // Act
    const options = redisClientOptions("redis://example:6379");

    // Assert
    expect(options.url).toBe("redis://example:6379");
    expect(options.disableOfflineQueue).toBe(true);
  });

  it("should bound how long a connection and a command may take", () => {
    // Act
    const options = redisClientOptions("redis://example:6379");

    // Assert
    expect(options.socket.connectTimeout).toBe(5_000);
    expect(options.commandOptions.timeout).toBe(5_000);
  });
});

describe("the reconnect strategy", () => {
  it("should double the delay with each retry", () => {
    // Act
    const delays = [0, 1, 2, 3].map((retries) => reconnectStrategy(retries));

    // Assert
    expect(delays).toEqual([100, 200, 400, 800]);
  });

  it("should never wait longer than five seconds", () => {
    // Act
    const delays = [6, 10, 50].map((retries) => reconnectStrategy(retries));

    // Assert
    expect(delays).toEqual([5_000, 5_000, 5_000]);
  });
});
