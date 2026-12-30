import { createHash } from "node:crypto";

import { expect, test } from "vitest";

import { sha256 } from "../src/sha256";

test("a text's SHA-256 is the one every other tool gives, whatever its length and letters", () => {
  const texts = [
    ...Array.from({ length: 140 }, (_, n) => "a".repeat(n)),
    "çay ☕ \uD83C\uDF75",
    "const a = 1;\n".repeat(20_000),
  ];
  for (const text of texts) {
    expect(sha256(text)).toBe(createHash("sha256").update(text).digest("hex"));
  }
});
