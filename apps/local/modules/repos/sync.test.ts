import { chmodSync, existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

import { branch, git, repo, scratch, write } from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import { fetchRemote } from "./sync";

/** A repo cloned from a bare one, its origin, as a clone of GitHub's is: no network, the remote a folder. */
const cloned = () => {
  const from = repo({ "a.txt": "a\n" });
  branch(from, "wt/old", { "b.txt": "b\n" });
  const origin = join(scratch(), "origin.git");
  git(from, "clone", "-q", "--bare", from, origin);
  const here = join(scratch(), "here");
  git(from, "clone", "-q", origin, here);
  return { origin, here };
};

/**
 * A stand-in git that writes what it was asked, and the prompts it was given, to a file, a line each, then answers nothing for
 * 30 s through a child of its own, as an askpass it ran would: the child's pid in `kid`.
 */
const stalled = () => {
  const dir = scratch();
  const said = join(dir, "said");
  const kid = join(dir, "kid");
  write(dir, {
    git: [
      "#!/bin/sh",
      `{ echo "$*"; echo "$GIT_TERMINAL_PROMPT"; echo "\${GIT_ASKPASS-unset}"; echo "$SSH_ASKPASS_REQUIRE"; echo "$GIT_SSH_COMMAND"; } > "${said}"`,
      `sleep 30 & echo $! > "${kid}"`,
      "wait",
      "",
    ].join("\n"),
  });
  chmodSync(join(dir, "git"), 0o755);
  return { git: join(dir, "git"), said, kid };
};

/** Whether a process is still there. */
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** Runs `go` with these environment variables set, put back after. */
const withEnv = async <T>(
  vars: Record<string, string | undefined>,
  go: () => Promise<T>
) => {
  const was = Object.fromEntries(
    Object.keys(vars).map((k) => [k, process.env[k]])
  );
  const set = (v: Record<string, string | undefined>) => {
    for (const [k, x] of Object.entries(v)) {
      if (x === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = x;
      }
    }
  };
  set(vars);
  try {
    return await go();
  } finally {
    set(was);
  }
};

describe("fetchRemote: the remote's branches brought in, by itself (ADR-117)", () => {
  test("origin fetched, a branch new there brought in and one gone from it pruned; a repo with no remote left alone", async () => {
    const { origin, here } = cloned();
    git(origin, "branch", "wt/new", "main");
    git(origin, "branch", "-D", "wt/old");
    expect(await fetchRemote(here)).toBe(true);
    expect(
      git(here, "branch", "-r", "--format=%(refname:short)")
        .split("\n")
        .filter(Boolean)
        .sort()
    ).toEqual(["origin", "origin/main", "origin/wt/new"]);
    expect(await fetchRemote(repo({ "a.txt": "a\n" }))).toBe(false);
  });

  test("git asked with no prompt of any kind, no askpass, ssh in batch mode; ended after the time limit with all it started, saying the remote didn't answer", async () => {
    const { here } = cloned();
    const { git: fake, said, kid } = stalled();
    const start = Date.now();
    await withEnv(
      { GIT_SSH_COMMAND: undefined, GIT_SSH: undefined },
      async () =>
        await expect(
          fetchRemote(here, { git: fake, limit: 300 })
        ).rejects.toThrow("origin didn't answer in 0.3 s")
    );
    // Not after the 30 s what it started takes
    expect(Date.now() - start).toBeLessThan(20_000);
    const [args, terminal, askpass, sshAskpass, ssh] = readFileSync(
      said,
      "utf-8"
    ).split("\n");
    expect(args).toMatch(
      /^-c core\.fsmonitor=false -c credential\.interactive=false -C .* fetch --prune --quiet --no-recurse-submodules origin$/
    );
    // An empty GIT_ASKPASS makes git skip core.askPass and SSH_ASKPASS, the desktop's password window
    expect([terminal, askpass, sshAskpass, ssh]).toEqual([
      "0",
      "",
      "never",
      "ssh -o BatchMode=yes",
    ]);
    // The askpass or ssh git started goes with it
    const pid = Number(readFileSync(kid, "utf-8"));
    for (let i = 0; i < 50 && alive(pid); i++) {
      await new Promise((r) => setTimeout(r, 20));
    }
    expect(alive(pid)).toBe(false);
  });

  test("the ssh command your setup gives git is kept, in batch mode: GIT_SSH_COMMAND, else the repo's core.sshCommand", async () => {
    const { here } = cloned();
    const ssh = async () => {
      const { git: fake, said } = stalled();
      await fetchRemote(here, { git: fake, limit: 100 }).catch(() => {});
      return readFileSync(said, "utf-8").split("\n")[4];
    };
    git(here, "config", "core.sshCommand", "ssh -i /keys/work");
    await withEnv(
      { GIT_SSH_COMMAND: undefined, GIT_SSH: undefined },
      async () => expect(await ssh()).toBe("ssh -i /keys/work -o BatchMode=yes")
    );
    await withEnv({ GIT_SSH_COMMAND: "ssh -F /my/config" }, async () =>
      expect(await ssh()).toBe("ssh -F /my/config -o BatchMode=yes")
    );
  });

  test("a remote that asks for a password is skipped, and no askpass is ever asked: not GIT_ASKPASS, not SSH_ASKPASS", async () => {
    // A stand-in for a remote that wants a sign-in no helper gives: every ask answered 401
    const server = createServer((_, res) =>
      res
        .writeHead(401, { "www-authenticate": 'Basic realm="t"' })
        .end("sign in")
    );
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    try {
      const { here } = cloned();
      const { port } = server.address() as AddressInfo;
      git(
        here,
        "remote",
        "set-url",
        "origin",
        `http://127.0.0.1:${port}/repo.git`
      );
      const dir = scratch();
      const asked = join(dir, "asked");
      write(dir, {
        askpass: `#!/bin/sh\necho "$1" >> "${asked}"\necho secret\n`,
      });
      chmodSync(join(dir, "askpass"), 0o755);
      await withEnv(
        {
          GIT_ASKPASS: join(dir, "askpass"),
          SSH_ASKPASS: join(dir, "askpass"),
        },
        async () =>
          await expect(fetchRemote(here, { limit: 20_000 })).rejects.toThrow(
            // git's words, as each version says them
            /password|username/i
          )
      );
      expect(existsSync(asked)).toBe(false);
    } finally {
      server.close();
    }
  });

  test("a remote git can't fetch says why, in git's words", async () => {
    const { here } = cloned();
    git(here, "remote", "set-url", "origin", join(scratch(), "gone.git"));
    await expect(fetchRemote(here)).rejects.toThrow(/gone\.git/);
  });
});
