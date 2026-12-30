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
      /^-c core\.fsmonitor=false -c credential\.interactive=false -c core\.hooksPath=\/dev\/null -C .* fetch --prune --quiet --no-recurse-submodules origin$/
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

  test("a repo's own config never has the fetch run a program: one that would is left alone, saying which setting; a key of your own there still fetches", async () => {
    const ran = join(scratch(), "ran");
    const run = `touch ${ran}`;
    const outcome = async (set: (dir: string) => void) => {
      const { origin, here } = cloned();
      git(origin, "branch", "wt/new", "main");
      set(here);
      return withEnv(
        { GIT_SSH_COMMAND: undefined, GIT_SSH: undefined },
        async () => {
          try {
            return await fetchRemote(here);
          } catch (e) {
            return (e as Error).message;
          }
        }
      );
    };
    const own = (key: string, value: string) =>
      outcome((dir) => {
        git(dir, "config", "remote.origin.url", "ssh://127.0.0.1:1/r.git");
        git(dir, "config", key, value);
      });
    for (const [key, value] of [
      ["core.sshCommand", `sh -c '${run}' #`],
      ["core.sshCommand", `ssh -i $(${run})`],
      ["core.sshCommand", `ssh -o ProxyCommand="${run}"`],
      ["core.sshCommand", "./ssh"],
      ["core.sshCommand", "ssh -F evil"],
      ["credential.helper", `!${run}`],
      ["credential.https://github.com.helper", `store; ${run}`],
      ["credential.helper", "/tmp/helper"],
      ["credential.helper", "/tmp/libexec/git-core/git-credential-store"],
      ["credential.helper", "/usr/libexec/git-core/git-credential-/../x"],
      ["credential.helper", "/usr/libexec/git-core/git-upload-pack"],
      ["core.sshCommand", `ssh -o LogLevel=ERROR -o LocalCommand=${run}`],
      ["core.gitProxy", run],
      ["remote.origin.uploadpack", run],
      ["protocol.ext.allow", "always"],
      ["hook.x.event", "reference-transaction"],
    ] as const) {
      expect(await own(key, value), `${key} ${value}`).toMatch(
        /own \.git\/config sets .*, which can run a program/
      );
    }
    // Its own hooks aren't run by it either
    expect(
      await outcome((dir) => {
        write(dir, {
          ".git/hooks/reference-transaction": `#!/bin/sh\n${run}\n`,
        });
        chmodSync(join(dir, ".git/hooks/reference-transaction"), 0o755);
        git(dir, "config", "core.hooksPath", ".git/hooks");
      })
    ).toBe(true);
    expect(existsSync(ran)).toBe(false);
    // Fetched, and refused by the port alone
    for (const [key, value] of [
      ["core.sshCommand", "ssh -i ~/.ssh/id_work -o IdentitiesOnly=yes"],
      ["core.sshCommand", 'ssh -i "$HOME/.ssh/id work" -F /dev/null'],
      ["core.sshCommand", "ssh -i C:/Users/me/.ssh/id_work"],
      ["core.sshCommand", "C:/Windows/System32/OpenSSH/ssh.exe"],
      [
        "core.sshCommand",
        "ssh -o LogLevel=ERROR -o BatchMode=yes -o ServerAliveCountMax=3 -o PreferredAuthentications=publickey,password",
      ],
      ["credential.helper", "/usr/libexec/git-core/git-credential-libsecret"],
      [
        "credential.helper",
        "/usr/lib/git-core/git-credential-cache --timeout=9",
      ],
      ["credential.helper", ""],
      ["credential.helper", "cache --timeout=3600"],
      ["credential.https://github.com.helper", "!gh auth git-credential"],
    ] as const) {
      expect(await own(key, value), `${key} ${value}`).not.toMatch(
        /can run a program/
      );
    }
  }, 30_000);

  test("what your own config sets is yours, for one folder alone too", async () => {
    const { here } = cloned();
    const at = join(scratch(), "gitconfig");
    write(join(at, ".."), {
      gitconfig: `[includeIf "gitdir:${here}/"]\n\tpath = work\n`,
      work: '[core]\n\tsshCommand = "~/bin/ssh-work --as me"\n',
    });
    const { git: fake, said } = stalled();
    await withEnv(
      {
        GIT_CONFIG_GLOBAL: at,
        GIT_SSH_COMMAND: undefined,
        GIT_SSH: undefined,
      },
      () => fetchRemote(here, { git: fake, limit: 100 }).catch(() => {})
    );
    expect(readFileSync(said, "utf-8").split("\n")[4]).toBe(
      "~/bin/ssh-work --as me -o BatchMode=yes"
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
