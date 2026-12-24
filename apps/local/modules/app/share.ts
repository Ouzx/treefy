import { execFile } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, delimiter, dirname, isAbsolute, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

/** Where Linux says which cgroup a process is in, and keeps them: each a folder, its limits files in it. */
const LINUX = { self: "/proc/self/cgroup", tree: "/sys/fs/cgroup" };

/** The server's share beside another program's: the same in front; a twentieth once left, as with none at all it couldn't hear you're back. */
const FULL = "100";
const LEFT = "5";

/** The name of the scope the server moves to. */
const SCOPE = `treefy-${process.pid}.scope`;

const read = (file: string) => {
  try {
    return readFileSync(file, "utf-8").trim();
  } catch {
    return "";
  }
};

/** The folder of the cgroup this process is in; undefined off Linux. */
const cgroup = ({ self, tree } = LINUX) => {
  const at = /^0::(.+)$/m.exec(read(self))?.[1];
  return at && join(tree, at);
};

/** That folder, once it is the server's own scope. */
const own = (linux = LINUX) => {
  const at = cgroup(linux);
  return at && basename(at) === SCOPE ? at : undefined;
};

/**
 * Whether the server may leave the scope it was started in: one of your session's programs, with no limit on it, as a low mode would
 * set. Out of any other, one over SSH among them, it would leave the limit behind, or end with the wrong session.
 */
const free = (linux = LINUX) => {
  let at = cgroup(linux);
  if (!at || !/\/user@\d+\.service\/app\.slice\/./.test(at)) {
    return false;
  }
  for (; basename(at) !== "app.slice"; at = dirname(at)) {
    for (const [limit, none] of [
      ["cpu.max", "max"],
      ["cpu.weight", FULL],
      ["memory.max", "max"],
    ] as const) {
      const [is] = read(join(at, limit)).split(" ");
      if (is && is !== none) {
        return false;
      }
    }
  }
  return true;
};

/** Asks your systemd, over D-Bus, for a scope of the server's own, and waits to be in it; one that isn't there, or refuses, changes nothing. */
async function move(linux = LINUX) {
  const asked = await new Promise<boolean>((done) =>
    execFile(
      "busctl",
      [
        ..."--user --quiet call org.freedesktop.systemd1 /org/freedesktop/systemd1 org.freedesktop.systemd1.Manager".split(
          " "
        ),
        ..."StartTransientUnit ssa(sv)a(sa(sv))".split(" "),
        ...`${SCOPE} fail 4 Description s treefy PIDs au 1 ${process.pid} Slice s app.slice CollectMode s inactive-or-failed 0`.split(
          " "
        ),
      ],
      { timeout: 5000 },
      (error) => done(!error)
    )
  );
  // It answers as it takes the job on, before it's done
  for (let i = 0; asked && !own(linux) && i < 100; i++) {
    await sleep(50);
  }
}

/**
 * On Linux with systemd, the share of the processor treefy's server and its gits take, by whether a window of the app is in front
 * (ADR-150): a full one as you work in it, however busy your agents keep the machine; a twentieth, and all that's spare, some seconds
 * after you turned to a game or another window. A lower priority (nice) would change nothing: each program is in a scope with an equal
 * share of its own, and a priority counts only inside one. So the first time it lets the others go first, the server moves to a scope
 * of its own, and from then on writes that scope's share itself: at once, where a program asked to would wait for its turn in it.
 */
export function shareBy({ wait = 5000, linux = LINUX } = {}) {
  let away = false;
  let leaving: ReturnType<typeof setTimeout> | undefined;
  const set = () => {
    const at = own(linux);
    if (at) {
      try {
        writeFileSync(join(at, "cpu.weight"), away ? LEFT : FULL);
      } catch {}
    }
  };
  return (front: boolean) => {
    clearTimeout(leaving);
    if (front) {
      away = false;
      set();
      return;
    }
    // A reload or a look elsewhere is over sooner than this
    leaving = setTimeout(async () => {
      away = true;
      if (!own(linux) && free(linux)) {
        await move(linux);
      }
      // By what holds now: you may be back since it asked
      set();
    }, wait);
    leaving.unref();
  };
}

/** A program you'll use, a folder dialog or an editor, as it's started out of the server's scope, so it has a full share of its own. */
export const apart = (
  cmd: string,
  args: string[],
  linux = LINUX
): [string, string[]] =>
  own(linux) &&
  // One that isn't here fails as it would have
  (isAbsolute(cmd) ||
    (process.env.PATH ?? "")
      .split(delimiter)
      .some((dir) => dir && existsSync(join(dir, cmd))))
    ? [
        "systemd-run",
        [
          ..."--user --scope --quiet --collect --slice=app.slice --".split(" "),
          cmd,
          ...args,
        ],
      ]
    : [cmd, args];
