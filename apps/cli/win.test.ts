import { expect, test, vi } from "vitest";

// What Windows' own path functions give, which git's forward-slash paths never match until they're normalised
vi.mock(import("node:path"), async (orig) => {
  const win = (await orig()).win32 as Awaited<ReturnType<typeof orig>>;
  return { ...win, default: win };
});

const { folder } = await import("./verbs");

test("a worktree's path as a review word is git's, with forward slashes, on Windows", () => {
  expect(folder("..\\wt-x", "C:\\work\\repo")).toBe("C:/work/wt-x");
  expect(folder("feature")).toBe("feature");
});
