import { expect, test } from "vitest";

import { emojify } from "./emoji";

test("emojify: GitHub's :shortcodes: as their emoji, anything else as written", () => {
  expect(emojify(":lipstick: (web) the tokens")).toBe("💄 (web) the tokens");
  expect(emojify(":sparkles::bug: two")).toBe("✨\uFE0F🐛 two");
  expect(emojify(":+1: and :-1:")).toBe("👍 and 👎");
  // One that reads as text by default asks for its emoji look
  expect(emojify(":recycle:")).toBe("♻️");
  // Not a name GitHub knows, or not a shortcode at all: left alone
  expect(emojify(":nope: at 10:30:00, a:b")).toBe(":nope: at 10:30:00, a:b");
});
