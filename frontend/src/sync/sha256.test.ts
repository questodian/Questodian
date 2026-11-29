import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { sha256 } from "./sha256";

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");

describe("SHA-256 without crypto.subtle", () => {
  it("matches Node's for empty, short, block-edge and larger inputs", () => {
    for (const size of [0, 1, 3, 55, 56, 63, 64, 65, 1000, 100_003]) {
      const data = new Uint8Array(size).map((_, i) => (i * 31 + 7) & 255);
      expect(hex(sha256(data))).toBe(createHash("sha256").update(data).digest("hex"));
    }
  });
});
