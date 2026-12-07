import { describe, expect, it } from "vitest";
import { readJson } from "../src/http/input";

describe("bounded JSON requests", () => {
  it("rejects malformed UTF-8 as client input, not an internal error", async () => {
    const request = new Request("http://localhost/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: new Uint8Array([123, 34, 120, 34, 58, 34, 255, 34, 125]),
    });
    await expect(readJson(request)).rejects.toMatchObject({
      code: "INVALID_INPUT",
      status: 400,
    });
  });
  it("enforces the actual body size even without a Content-Length header", async () => {
    const request = new Request("http://localhost/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "x".repeat(300 * 1024) }),
    });
    await expect(readJson(request)).rejects.toMatchObject({
      code: "PAYLOAD_TOO_LARGE",
      status: 413,
    });
  });
});
