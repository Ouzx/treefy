import { readdirSync, readFileSync, readlinkSync, statSync } from "node:fs";
import { connect } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";

/** Whether a command line is a treefy app: the treefy binary, or treefy.ts run by Bun, followed by `app`; never `treefy mcp` or another. */
export const isTreefyApp = (argv: readonly string[]) =>
  argv.some(
    (a, i) => /(^|[/\\])treefy(\.ts|\.exe)?$/.test(a) && argv[i + 1] === "app"
  );

/** The process that listens on 127.0.0.1 at a port, as Linux's /proc tells it: the socket's inode, then the process that holds it. */
export function listenerOf(port: number): number | undefined {
  const hex = port.toString(16).toUpperCase().padStart(4, "0");
  const inodes = new Set<string>();
  for (const table of ["/proc/net/tcp", "/proc/net/tcp6"]) {
    let text = "";
    try {
      text = readFileSync(table, "utf-8");
    } catch {
      continue;
    }
    for (const line of text.split("\n").slice(1)) {
      const f = line.trim().split(/\s+/);
      // Its local address, 127.0.0.1 or :: mapped, at this port, and the state LISTEN (0A)
      if (f[1]?.endsWith(`:${hex}`) && f[3] === "0A" && f[9]) {
        inodes.add(f[9]);
      }
    }
  }
  if (!inodes.size) {
    return undefined;
  }
  for (const pid of readdirSync("/proc").filter((d) => /^\d+$/.test(d))) {
    try {
      for (const fd of readdirSync(`/proc/${pid}/fd`)) {
        const at = /^socket:\[(\d+)\]$/.exec(
          readlinkSync(`/proc/${pid}/fd/${fd}`)
        );
        if (at && inodes.has(at[1]!)) {
          return Number(pid);
        }
      }
    } catch {}
  }
  return undefined;
}

/** Whether a process of this user listens on 127.0.0.1 at a port; elsewhere than Linux, where /proc can't tell, taken as so. */
export function ours(port: number) {
  if (process.platform !== "linux") {
    return true;
  }
  const pid = listenerOf(port);
  try {
    return (
      pid !== undefined && statSync(`/proc/${pid}`).uid === process.getuid?.()
    );
  } catch {
    return false;
  }
}

/** Whether something listens on 127.0.0.1 at a port. */
export const taken = (port: number) =>
  new Promise<boolean>((done) => {
    const s = connect(port, "127.0.0.1")
      .once("connect", () => (s.destroy(), done(true)))
      .once("error", () => done(false));
  });

/** Waits until nothing listens on a port, at most a few seconds; whether it is free. */
export async function freed(port: number) {
  for (let i = 0; i < 50; i++) {
    if (!(await taken(port))) {
      return true;
    }
    await sleep(100);
  }
  return false;
}

/**
 * Stops the treefy app that listens on a port, as one from before it could be asked to step aside: only the process that listens
 * there, only yours, only a treefy app by its command line; never `treefy mcp`, another treefy command or another program. Linux
 * only, where /proc tells the listener; whether it stopped and the port is free.
 */
export async function stopApp(port: number) {
  if (process.platform !== "linux") {
    return false;
  }
  const pid = listenerOf(port);
  if (pid === undefined || pid === process.pid) {
    return false;
  }
  try {
    if (statSync(`/proc/${pid}`).uid !== process.getuid?.()) {
      return false;
    }
    const argv = readFileSync(`/proc/${pid}/cmdline`, "utf-8")
      .split("\0")
      .filter(Boolean);
    if (!isTreefyApp(argv)) {
      return false;
    }
    process.kill(pid, "SIGTERM");
  } catch {
    return false;
  }
  return freed(port);
}
