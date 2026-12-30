import type { FSWatcher } from "node:fs";

import { repo, scratch } from "@treefy/core/test/fixture";
import { expect, test, vi } from "vitest";

import { io } from "../../shared/io";

const made: { dir: string; w: FSWatcher }[] = [];
vi.mock(import("node:fs"), async (orig) => {
  const fs = await orig();
  const watch = ((dir: string, ...rest: [never]) => {
    const w = fs.watch(dir, ...rest);
    made.push({ dir, w });
    return w;
  }) as typeof fs.watch;
  return { ...fs, watch };
});
const { watchRepo, watchReview, watchStore } = await import("./watch");

test("a watch that fails, as Windows says a folder removed, ends no app: it's a change, and the folder is watched again while it's there", async () => {
  const dir = repo({ "src/a.ts": "a\n" });
  const changed = vi.fn<() => void>();
  const on = watchRepo(io, dir, changed, 20, 50);
  await on.ready;
  const src = () => made.filter((x) => x.dir.endsWith("/src"));
  expect(src()).toHaveLength(1);
  const gone = Object.assign(new Error("EPERM"), { code: "EPERM" });
  src()[0]!.w.emit("error", gone);
  await vi.waitFor(() => expect(changed).toHaveBeenCalledWith());
  expect(src()).toHaveLength(2);
  on.stop();
  const store = Promise.resolve(scratch());
  for (const kept of [
    watchReview(store, changed),
    watchStore(store, changed),
  ]) {
    await kept.ready;
    expect(() => made.at(-1)!.w.emit("error", gone)).not.toThrow();
    kept.stop();
  }
});
