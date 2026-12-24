import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { scratch } from "@treefy/core/test/fixture";
import { afterEach, describe, expect, test, vi } from "vitest";

import { apart, shareBy } from "./share";

const SCOPE = `treefy-${process.pid}.scope`;
const APPS = "/user.slice/user@1000.service/app.slice";

/** A stand-in for Linux's cgroups and systemd's busctl: the server in `from`, which the busctl moves to its own scope, or can't. */
function linux(
  from: string,
  { limits = {}, moves = true }: { limits?: object; moves?: boolean } = {}
) {
  const tree = scratch();
  const bin = scratch();
  const self = join(tree, "self");
  const scope = `${APPS}/${SCOPE}`;
  for (const at of [from, scope]) {
    mkdirSync(join(tree, at), { recursive: true });
  }
  for (const [file, value] of Object.entries({
    "cpu.max": "max 100000",
    "cpu.weight": "100",
    ...limits,
  })) {
    writeFileSync(join(tree, from, file), `${value}\n`);
  }
  writeFileSync(self, `0::${from}\n`);
  writeFileSync(
    join(bin, "busctl"),
    `#!/bin/sh\nshift 6\necho "$*" >> ${bin}/asked\n${moves ? `(sleep 0.2; echo "0::${scope}" > ${self}) > /dev/null 2>&1 &` : "exit 1"}\n`,
    { mode: 0o755 }
  );
  vi.stubEnv("PATH", `${bin}:${process.env.PATH}`);
  const said = (file: string) =>
    existsSync(file) ? readFileSync(file, "utf-8").trim() : undefined;
  return {
    linux: { self, tree },
    share: () => said(join(tree, scope, "cpu.weight")),
    asked: () => said(join(bin, "asked"))?.split("\n") ?? [],
  };
}

afterEach(() => void vi.unstubAllEnvs());

describe("treefy's share of the processor (ADR-150)", () => {
  test("moves to a scope of its own the first time you've left it a while, and takes a twentieth; back in front, a full share at once; a reload is no leaving", async () => {
    const on = linux(`${APPS}/app-shell.scope`);
    const front = shareBy({ wait: 50, linux: on.linux });
    front(true);
    front(false);
    front(true);
    await sleep(120);
    expect(on.asked()).toEqual([]);
    front(false);
    await expect.poll(on.share).toBe("5");
    expect(on.asked()).toEqual([
      `StartTransientUnit ssa(sv)a(sa(sv)) ${SCOPE} fail 4 Description s treefy PIDs au 1 ${process.pid} Slice s app.slice CollectMode s inactive-or-failed 0`,
    ]);
    front(true);
    expect(on.share()).toBe("100");
    front(false);
    await expect.poll(on.share).toBe("5");
    expect(on.asked()).toHaveLength(1);
  });

  test("back in front while it moves, it ends with a full share", async () => {
    const on = linux(`${APPS}/app-shell.scope`);
    const front = shareBy({ wait: 0, linux: on.linux });
    front(false);
    await sleep(1);
    front(true);
    await expect.poll(on.share).toBe("100");
  });

  test.each([
    ["a quota", `${APPS}/app-a.scope`, { "cpu.max": "50000 100000" }],
    ["a smaller share", `${APPS}/app-a.scope`, { "cpu.weight": "20" }],
    ["a session over SSH", "/user.slice/user-1000.slice/session-3.scope", {}],
  ])("stays in a scope with %s", async (_, from, limits) => {
    const on = linux(from, { limits });
    shareBy({ wait: 0, linux: on.linux })(false);
    await sleep(60);
    expect([on.asked(), on.share()]).toEqual([[], undefined]);
  });

  test("with no systemd to ask, or off Linux, nothing changes", async () => {
    const on = linux(`${APPS}/app-a.scope`, { moves: false });
    shareBy({ wait: 0, linux: on.linux })(false);
    await expect.poll(on.asked).toHaveLength(1);
    await sleep(30);
    expect(on.share()).toBeUndefined();
    expect(() =>
      shareBy({ wait: 0, linux: { self: "/nowhere", tree: "/nowhere" } })(true)
    ).not.toThrow();
  });

  test("a program you'll use starts out of its scope, one that isn't here as it would have", () => {
    const before = linux(`${APPS}/app-a.scope`);
    expect(apart("sh", ["-c", "x"], before.linux)).toEqual(["sh", ["-c", "x"]]);
    const after = linux(`${APPS}/${SCOPE}`);
    expect(apart("sh", ["-c", "x"], after.linux)).toEqual([
      "systemd-run",
      [
        "--user",
        "--scope",
        "--quiet",
        "--collect",
        "--slice=app.slice",
        "--",
        "sh",
        "-c",
        "x",
      ],
    ]);
    expect(apart("no-such-program", [], after.linux)).toEqual([
      "no-such-program",
      [],
    ]);
  });
});
