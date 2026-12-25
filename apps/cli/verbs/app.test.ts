import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

import * as fx from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import pkg from "../package.json";
import { CLI } from "../shared/fixture";
import { web, browsers } from "../shared/web";

test("treefy app prints its address with the run's key once it listens", async () => {
  const { spawn } = await import("node:child_process");
  const { createServer } = await import("node:net");
  const dir = fx.repo({ "src/a.ts": "export const a = 1\n" });
  const config = mkdtempSync(join(tmpdir(), "treefy-config-"));
  // A port nothing listens on
  const port = await new Promise<number>((done) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => done(p));
    });
  });
  const server = spawn(
    "bun",
    [`${CLI}`, "app", "--no-open", "--port", String(port)],
    {
      cwd: dir,
      env: { ...process.env, XDG_CONFIG_HOME: config, XDG_DATA_HOME: config },
    }
  );
  try {
    const url = await new Promise<string>((done, fail) => {
      let out = "";
      server.stdout.on("data", (d: Buffer) => {
        out += d.toString();
        if (out.includes("\n")) {
          done(out.trim());
        }
      });
      server.on("exit", (code) => fail(new Error(`exited ${code}`)));
    });
    // Its address with the run's key, which the API asks for, as the file only you can read holds it
    const key = readFileSync(`${config}/treefy/keys/${port}`, "utf-8");
    expect(url).toBe(`http://127.0.0.1:${port}/?key=${key}`);
    const base = `http://127.0.0.1:${port}/`;
    expect((await fetch(`${base}api/projects`)).status).toBe(401);
    expect(
      await (
        await fetch(`${base}api/projects`, {
          headers: { authorization: `Bearer ${key}` },
        })
      ).json()
    ).toEqual([dir.split("/").at(-1)]);
  } finally {
    server.kill();
    rmSync(config, { recursive: true, force: true });
  }
});

test.skipIf(process.platform !== "linux")(
  "with no Chromium-family browser, treefy app opens the app in the default one through a page only you can read, never the key: a browser's command line is there for others on the machine to read; a snap browser, which can't read a hidden folder, gets the bare address",
  async () => {
    const { spawn } = await import("node:child_process");
    const dir = fx.repo({ "src/a.ts": "export const a = 1\n" });
    // What opens an HTML file: a browser installed as a package, then one installed as a snap
    for (const exec of [
      "/usr/bin/firefox %u",
      "env BAMF_DESKTOP_FILE_HINT=/var/lib/snapd/desktop/applications/firefox_firefox.desktop /snap/bin/firefox %u",
    ]) {
      const config = mkdtempSync(join(tmpdir(), "treefy-config-"));
      mkdirSync(`${config}/applications`);
      writeFileSync(
        `${config}/applications/web.desktop`,
        `[Desktop Entry]\nType=Application\nName=Web\nExec=${exec}\n`
      );
      // The opener, a script that writes down what it was asked to open, and xdg-mime naming the browser
      const bin = mkdtempSync(join(tmpdir(), "treefy-bin-"));
      writeFileSync(
        `${bin}/xdg-open`,
        `#!/bin/sh\nprintf '%s' "$1" > ${bin}/opened\n`,
        { mode: 0o755 }
      );
      writeFileSync(`${bin}/xdg-mime`, "#!/bin/sh\necho web.desktop\n", {
        mode: 0o755,
      });
      const server = spawn("bun", [`${CLI}`, "app", "--port", "0"], {
        cwd: dir,
        env: {
          ...process.env,
          PATH: `${bin}:${process.env.PATH}`,
          TREEFY_BROWSER: "",
          XDG_CONFIG_HOME: config,
          XDG_DATA_HOME: config,
          XDG_DATA_DIRS: `${config}/none`,
        },
      });
      try {
        const printed = await new Promise<string>((done, fail) => {
          let out = "";
          server.stdout.on("data", (d: Buffer) => {
            out += d.toString();
            if (out.includes("\n")) {
              done(out.trim());
            }
          });
          server.on("exit", (code) => fail(new Error(`exited ${code}`)));
        });
        const was = () =>
          existsSync(`${bin}/opened`) && readFileSync(`${bin}/opened`, "utf-8");
        for (let i = 0; i < 100 && !was(); i++) {
          await new Promise((done) => setTimeout(done, 50));
        }
        const opened = readFileSync(`${bin}/opened`, "utf-8");
        const key = printed.slice(printed.indexOf("=") + 1);
        expect(opened).not.toContain(key);
        if (exec.includes("/snap/")) {
          // The address alone, whose page says to open the printed link
          expect(opened).toBe(printed.slice(0, printed.indexOf("?")));
          continue;
        }
        // A file only you can read, in a folder only you can open, that sends the browser on to the printed address
        const page = `${config}/treefy/keys/${new URL(printed).port}.html`;
        expect(opened).toBe(pathToFileURL(page).href);
        expect(statSync(page).mode & 0o777).toBe(0o600);
        expect(statSync(dirname(page)).mode & 0o777).toBe(0o700);
        expect(readFileSync(page, "utf-8")).toContain(
          `<meta http-equiv="refresh" content="0;url=${printed}">`
        );
      } finally {
        server.kill();
        rmSync(config, { recursive: true, force: true });
        rmSync(bin, { recursive: true, force: true });
      }
    }
  }
);

test.skipIf(process.platform !== "linux")(
  "treefy app opens the app in a window of its own when a Chromium-family browser is on the PATH: --app with the opener page, never the key",
  async () => {
    const dir = fx.repo({ "src/a.ts": "export const a = 1\n" });
    const config = mkdtempSync(join(tmpdir(), "treefy-config-"));
    const { bin, opened, profiles } = browsers();
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      XDG_CONFIG_HOME: config,
      XDG_DATA_HOME: config,
    };
    delete env.TREEFY_BROWSER;
    const { printed, server } = await web(dir, ["--port", "0"], env);
    try {
      const page = `${config}/treefy/keys/${new URL(printed).port}.html`;
      expect(await opened()).toEqual([
        `--app=${pathToFileURL(page).href}?app=1`,
      ]);
      // In a profile of treefy's own beside its keys, its folder Default, so its Wayland app id is the one the menu entry names
      expect(profiles()).toEqual([
        `--user-data-dir=${config}/treefy/chrome`,
        "--profile-directory=Default",
        "--no-first-run",
        "--no-default-browser-check",
      ]);
    } finally {
      server.kill();
      rmSync(config, { recursive: true, force: true });
      rmSync(bin, { recursive: true, force: true });
    }
  }
);

test.skipIf(process.platform !== "linux")(
  "a second treefy app on a port treefy app already serves hands its repo to that one, which opens it in a window, and ends",
  async () => {
    const { createServer } = await import("node:net");
    const first = fx.repo({ "src/a.ts": "export const a = 1\n" });
    const second = fx.repo({ "src/b.ts": "export const b = 1\n" });
    const config = mkdtempSync(join(tmpdir(), "treefy-config-"));
    const { bin, opened } = browsers();
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      XDG_CONFIG_HOME: config,
      XDG_DATA_HOME: config,
    };
    delete env.TREEFY_BROWSER;
    const port = await new Promise<number>((done) => {
      const s = createServer().listen(0, "127.0.0.1", () => {
        const p = (s.address() as { port: number }).port;
        s.close(() => done(p));
      });
    });
    const { printed, server } = await web(
      first,
      ["--no-open", "--port", String(port)],
      env
    );
    try {
      const again = spawnSync(
        "bun",
        [`${CLI}`, "app", "--port", String(port)],
        {
          cwd: second,
          encoding: "utf-8",
          env,
          timeout: 20_000,
        }
      );
      // The same address and key: the run already going
      expect([again.status, again.stdout.trim()]).toEqual([0, printed]);
      const key = readFileSync(`${config}/treefy/keys/${port}`, "utf-8");
      const names = await (
        await fetch(`http://127.0.0.1:${port}/api/projects`, {
          headers: { authorization: `Bearer ${key}` },
        })
      ).json();
      const name = second.split("/").at(-1)!;
      expect(names).toEqual([first.split("/").at(-1), name]);
      const page = pathToFileURL(`${config}/treefy/keys/${port}.html`).href;
      expect(await opened()).toEqual([
        `--app=${page}?project=${encodeURIComponent(name)}&app=1`,
      ]);
    } finally {
      server.kill();
      rmSync(config, { recursive: true, force: true });
      rmSync(bin, { recursive: true, force: true });
    }
  }
);

describe.runIf(process.platform === "linux")(
  "a treefy app ended by a signal leaves no key files",
  () => {
    test.each(["SIGINT", "SIGTERM", "SIGHUP"] as const)("%s", async (sig) => {
      const config = mkdtempSync(join(tmpdir(), "treefy-config-"));
      const env = {
        ...process.env,
        XDG_CONFIG_HOME: config,
        XDG_DATA_HOME: config,
      };
      const repo = fx.repo({ "src/a.ts": "export const a = 1\n" });
      const { printed, server } = await web(
        repo,
        ["--no-open", "--port", "0"],
        env
      );
      try {
        const port = new URL(printed).port;
        const key = `${config}/treefy/keys/${port}`;
        expect(existsSync(key)).toBe(true);
        const gone = new Promise((done) => server.once("exit", done));
        server.kill(sig);
        await gone;
        expect(existsSync(key)).toBe(false);
        expect(existsSync(`${key}.html`)).toBe(false);
      } finally {
        server.kill();
        rmSync(config, { recursive: true, force: true });
      }
    });
  }
);

describe.runIf(process.platform === "linux")(
  "a treefy app of another version steps aside, so a launch after an update shows the version installed",
  () => {
    const setup = async () => {
      const { createServer } = await import("node:net");
      const config = mkdtempSync(join(tmpdir(), "treefy-config-"));
      const env: NodeJS.ProcessEnv = {
        ...process.env,
        XDG_CONFIG_HOME: config,
        XDG_DATA_HOME: config,
      };
      const port = await new Promise<number>((done) => {
        const s = createServer().listen(0, "127.0.0.1", () => {
          const p = (s.address() as { port: number }).port;
          s.close(() => done(p));
        });
      });
      const version = async (printed: string) => {
        const key = readFileSync(`${config}/treefy/keys/${port}`, "utf-8");
        return (
          (await (
            await fetch(new URL("/api/version", printed), {
              headers: { authorization: `Bearer ${key}` },
            })
          ).json()) as { version: string }
        ).version;
      };
      return { config, env, port, version };
    };

    test("one that can be asked, as from 0.7.0 on, quits when asked, and this one serves", async () => {
      const { spawn } = await import("node:child_process");
      const { config, env, port, version } = await setup();
      const repo = fx.repo({ "src/a.ts": "export const a = 1\n" });
      // A server of another version: the same code, told it is 0.0.1
      const older = `${config}/older.ts`;
      writeFileSync(
        older,
        `import { serve } from ${JSON.stringify(`${import.meta.dirname}/../../local/server.ts`)};\n` +
          `const s = await serve({ root: ${JSON.stringify(repo)}, port: ${port}, version: "0.0.1", warm: false });\nconsole.log(s.url);\n`
      );
      const old = spawn("bun", [older], { cwd: repo, env });
      await new Promise((done) => old.stdout.once("data", done));
      const gone = new Promise((done) => old.once("exit", done));
      const { printed, server } = await web(
        repo,
        ["--no-open", "--port", String(port)],
        env
      );
      try {
        await gone;
        expect(await version(printed)).toBe(pkg.version);
      } finally {
        server.kill();
        old.kill();
        rmSync(config, { recursive: true, force: true });
      }
    });

    test("one from before, which can't be asked (0.5.0, 0.6.0), is stopped: the treefy app listening on the port, yours", async () => {
      const { spawn } = await import("node:child_process");
      const { config, env, port, version } = await setup();
      const repo = fx.repo({ "src/a.ts": "export const a = 1\n" });
      // As 0.6.0 answers: its key kept, and no /api/version, as every route but the project list names a project
      mkdirSync(`${config}/treefy/keys`, { recursive: true });
      writeFileSync(`${config}/treefy/keys/${port}`, "old-key");
      const bin = mkdtempSync(join(tmpdir(), "treefy-old-"));
      writeFileSync(
        `${bin}/treefy`,
        `#!/usr/bin/env node\nrequire("node:http").createServer((q, r) => r.writeHead(400).end("project is required")).listen(${port}, "127.0.0.1", () => console.log("up"));\n`,
        { mode: 0o755 }
      );
      const old = spawn(`${bin}/treefy`, ["app", "--port", String(port)]);
      await new Promise((done) => old.stdout.once("data", done));
      const gone = new Promise((done) => old.once("exit", done));
      const { printed, server } = await web(
        repo,
        ["--no-open", "--port", String(port)],
        env
      );
      try {
        await gone;
        expect(await version(printed)).toBe(pkg.version);
      } finally {
        server.kill();
        old.kill();
        rmSync(config, { recursive: true, force: true });
        rmSync(bin, { recursive: true, force: true });
      }
    });

    test("a treefy app that refuses this key (a stale key file, 401) is never stopped: its version is unknown", async () => {
      const { spawn } = await import("node:child_process");
      const { config, env, port } = await setup();
      const repo = fx.repo({ "src/a.ts": "export const a = 1\n" });
      mkdirSync(`${config}/treefy/keys`, { recursive: true });
      writeFileSync(`${config}/treefy/keys/${port}`, "stale-key");
      const bin = mkdtempSync(join(tmpdir(), "treefy-other-config-"));
      writeFileSync(
        `${bin}/treefy`,
        `#!/usr/bin/env node\nrequire("node:http").createServer((q, r) => r.writeHead(401).end()).listen(${port}, "127.0.0.1", () => console.log("up"));\n`,
        { mode: 0o755 }
      );
      const other = spawn(`${bin}/treefy`, ["app", "--port", String(port)]);
      await new Promise((done) => other.stdout.once("data", done));
      try {
        spawnSync(
          "bun",
          [`${CLI}`, "app", "--no-open", "--port", String(port)],
          { cwd: repo, encoding: "utf-8", env, timeout: 20_000 }
        );
        expect(other.exitCode).toBeNull();
        expect(other.signalCode).toBeNull();
      } finally {
        other.kill();
        rmSync(config, { recursive: true, force: true });
        rmSync(bin, { recursive: true, force: true });
      }
    });

    test("another program on the port is never stopped: it says so, and this one doesn't start", async () => {
      const { spawn } = await import("node:child_process");
      const { config, env, port } = await setup();
      const repo = fx.repo({ "src/a.ts": "export const a = 1\n" });
      mkdirSync(`${config}/treefy/keys`, { recursive: true });
      writeFileSync(`${config}/treefy/keys/${port}`, "old-key");
      const bin = mkdtempSync(join(tmpdir(), "treefy-other-"));
      writeFileSync(
        `${bin}/other`,
        `#!/usr/bin/env node\nrequire("node:http").createServer((q, r) => r.writeHead(400).end()).listen(${port}, "127.0.0.1", () => console.log("up"));\n`,
        { mode: 0o755 }
      );
      const other = spawn(`${bin}/other`, ["app"]);
      await new Promise((done) => other.stdout.once("data", done));
      try {
        const run = spawnSync(
          "bun",
          [`${CLI}`, "app", "--no-open", "--port", String(port)],
          { cwd: repo, encoding: "utf-8", env, timeout: 20_000 }
        );
        expect(run.stderr).toContain(
          `treefy app of an older version serves port ${port} and couldn't be stopped`
        );
        expect(other.exitCode).toBeNull();
      } finally {
        other.kill();
        rmSync(config, { recursive: true, force: true });
        rmSync(bin, { recursive: true, force: true });
      }
    });
  }
);

test("treefy app started while another is starting on its port, its key not written yet, waits for it and hands it its repo", async () => {
  const { spawn } = await import("node:child_process");
  const { createServer } = await import("node:http");
  const config = mkdtempSync(join(tmpdir(), "treefy-config-"));
  const taken: string[] = [];
  // The other one, listening already: it answers as this version does, by the key it writes a second later
  const other = createServer((req, res) => {
    if (req.headers.authorization !== "Bearer theirs") {
      res.writeHead(401).end();
      return;
    }
    if (req.url?.startsWith("/api/version")) {
      res.end(JSON.stringify({ version: pkg.version }));
      return;
    }
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      taken.push((JSON.parse(body) as { path: string }).path);
      res.end(JSON.stringify({ name: "a" }));
    });
  });
  const port = await new Promise<number>((done) =>
    other.listen(0, "127.0.0.1", () =>
      done((other.address() as { port: number }).port)
    )
  );
  const cwd = fx.repo({ "a.ts": "a\n" });
  const late = setTimeout(() => {
    mkdirSync(`${config}/treefy/keys`, { recursive: true });
    writeFileSync(`${config}/treefy/keys/${port}`, "theirs", { mode: 0o600 });
  }, 1000);
  try {
    const run = spawn(
      "bun",
      [`${CLI}`, "app", "--no-open", "--port", String(port)],
      {
        cwd,
        env: { ...process.env, XDG_CONFIG_HOME: config, XDG_DATA_HOME: config },
      }
    );
    let said = "";
    for (const s of [run.stdout, run.stderr]) {
      s.on("data", (d: Buffer) => (said += d.toString()));
    }
    const code = await new Promise((done) => run.on("exit", done));
    expect([said.trim(), code, taken]).toEqual([
      `http://127.0.0.1:${port}/?key=theirs`,
      0,
      [cwd],
    ]);
  } finally {
    clearTimeout(late);
    other.close();
  }
}, 20_000);

test("treefy app started in three repos at the same moment: one serves, the others hand it theirs and end", async () => {
  const { spawn } = await import("node:child_process");
  const { createServer } = await import("node:net");
  const config = mkdtempSync(join(tmpdir(), "treefy-config-"));
  const port = await new Promise<number>((done) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => done(p));
    });
  });
  const repos = ["a", "b", "c"].map((x) => fx.repo({ [`${x}.ts`]: `${x}\n` }));
  const runs = repos.map((cwd) =>
    spawn("bun", [`${CLI}`, "app", "--no-open", "--port", String(port)], {
      cwd,
      env: { ...process.env, XDG_CONFIG_HOME: config, XDG_DATA_HOME: config },
    })
  );
  try {
    const ended: (number | null)[] = [];
    const said = await Promise.all(
      runs.map(
        (run) =>
          new Promise<string>((done) => {
            let out = "";
            for (const s of [run.stdout, run.stderr]) {
              s.on("data", (d: Buffer) => {
                out += d.toString();
                if (out.includes("\n")) {
                  done(out.trim());
                }
              });
            }
            run.on("exit", (code) => ended.push(code));
          })
      )
    );
    const key = readFileSync(`${config}/treefy/keys/${port}`, "utf-8");
    const url = `http://127.0.0.1:${port}/?key=${key}`;
    expect(said).toEqual([url, url, url]);
    const served = await fetch(`http://127.0.0.1:${port}/api/projects`, {
      headers: { authorization: `Bearer ${key}` },
    });
    expect(((await served.json()) as string[]).sort()).toEqual(
      repos.map((r) => basename(r)).sort()
    );
    // The two others read nothing ahead for a server they aren't
    await expect.poll(() => ended, { timeout: 10_000 }).toEqual([0, 0]);
  } finally {
    for (const run of runs) {
      run.kill();
    }
    rmSync(config, { recursive: true, force: true });
  }
});

test("outside a git repo, treefy app serves the repos connected before; with none, it serves none, and the app asks for one", async () => {
  const away = mkdtempSync(join(tmpdir(), "treefy-away-"));
  const repo = fx.repo({ "src/a.ts": "export const a = 1\n" });
  const config = mkdtempSync(join(tmpdir(), "treefy-config-"));
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    XDG_CONFIG_HOME: config,
    XDG_DATA_HOME: config,
  };
  const projects = async (printed: string) => {
    const key = readFileSync(
      `${config}/treefy/keys/${new URL(printed).port}`,
      "utf-8"
    );
    return (
      await fetch(new URL("/api/projects", printed), {
        headers: { authorization: `Bearer ${key}` },
      })
    ).json();
  };
  const none = await web(away, ["--no-open", "--port", "0"], env);
  try {
    expect(await projects(none.printed)).toEqual([]);
  } finally {
    none.server.kill();
  }
  mkdirSync(`${config}/treefy`, { recursive: true });
  writeFileSync(
    `${config}/treefy/repos.json`,
    JSON.stringify([`${away}/gone`, repo])
  );
  const { printed, server } = await web(
    away,
    ["--no-open", "--port", "0"],
    env
  );
  try {
    const key = readFileSync(
      `${config}/treefy/keys/${new URL(printed).port}`,
      "utf-8"
    );
    const names = await (
      await fetch(new URL("/api/projects", printed), {
        headers: { authorization: `Bearer ${key}` },
      })
    ).json();
    expect(names).toEqual([repo.split("/").at(-1)]);
  } finally {
    server.kill();
    rmSync(config, { recursive: true, force: true });
  }
});

test("a start that fails for more than its port says why at once, as with a list of repos cut half way", () => {
  const dir = fx.repo({ "src/a.ts": "export const a = 1\n" });
  const config = fx.scratch();
  const list = `${config}/treefy/repos.json`;
  fx.write(config, { "treefy/repos.json": '["/x' });
  const from = Date.now();
  const { status, stderr } = spawnSync(
    "bun",
    [CLI, "app", "--no-open", "--port", "0"],
    {
      cwd: dir,
      encoding: "utf-8",
      env: { ...process.env, XDG_CONFIG_HOME: config },
    }
  );
  expect([status, stderr]).toEqual([
    1,
    expect.stringContaining(`treefy: ${list} can't be read: `),
  ]);
  // Not after the ten seconds a launch beside this one would have to start
  expect(Date.now() - from).toBeLessThan(8000);
});

test.skipIf(process.platform !== "linux")(
  "outside a git repo, a second treefy app only shows the running one's app, at the project it had open",
  async () => {
    const { createServer } = await import("node:net");
    const first = fx.repo({ "src/a.ts": "export const a = 1\n" });
    const away = mkdtempSync(join(tmpdir(), "treefy-away-"));
    const config = mkdtempSync(join(tmpdir(), "treefy-config-"));
    const { bin, opened } = browsers();
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      XDG_CONFIG_HOME: config,
      XDG_DATA_HOME: config,
    };
    delete env.TREEFY_BROWSER;
    const port = await new Promise<number>((done) => {
      const s = createServer().listen(0, "127.0.0.1", () => {
        const p = (s.address() as { port: number }).port;
        s.close(() => done(p));
      });
    });
    const { printed, server } = await web(
      first,
      ["--no-open", "--port", String(port)],
      env
    );
    try {
      const again = spawnSync(
        "bun",
        [`${CLI}`, "app", "--port", String(port)],
        { cwd: away, encoding: "utf-8", env, timeout: 20_000 }
      );
      expect([again.status, again.stdout.trim()]).toEqual([0, printed]);
      const page = pathToFileURL(`${config}/treefy/keys/${port}.html`).href;
      expect(await opened()).toEqual([`--app=${page}?app=1`]);
    } finally {
      server.kill();
      rmSync(config, { recursive: true, force: true });
      rmSync(bin, { recursive: true, force: true });
    }
  }
);

test.skipIf(process.platform !== "linux")(
  "treefy app --review opens the app at the change treefy review would read: a branch's own commits, else the uncommitted changes; handed over the same way",
  async () => {
    const { createServer } = await import("node:net");
    const dir = fx.repo({ "src/a.ts": "export const a = 1\n" });
    fx.branch(dir, "topic", { "src/a.ts": "export const a = 2\n" });
    fx.git(dir, "checkout", "-q", "topic");
    const config = mkdtempSync(join(tmpdir(), "treefy-config-"));
    const { bin, opened } = browsers();
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      XDG_CONFIG_HOME: config,
      XDG_DATA_HOME: config,
    };
    delete env.TREEFY_BROWSER;
    const port = await new Promise<number>((done) => {
      const s = createServer().listen(0, "127.0.0.1", () => {
        const p = (s.address() as { port: number }).port;
        s.close(() => done(p));
      });
    });
    const name = dir.split("/").at(-1)!;
    const page = pathToFileURL(`${config}/treefy/keys/${port}.html`).href;
    const at = (entry: string) =>
      `--app=${page}?project=${encodeURIComponent(name)}&app=1#review?entry=${encodeURIComponent(entry)}`;
    const { server } = await web(
      dir,
      ["--review", "--port", String(port)],
      env
    );
    try {
      expect(await opened()).toEqual([at("branch:topic")]);
      // Back on main, with nothing of its own but a file changed: the uncommitted changes, through the run already going
      fx.git(dir, "checkout", "-q", "main");
      writeFileSync(`${dir}/src/a.ts`, "export const a = 3\n");
      const again = spawnSync(
        "bun",
        [`${CLI}`, "app", "--review", "--port", String(port)],
        { cwd: dir, encoding: "utf-8", env, timeout: 20_000 }
      );
      expect(again.status).toBe(0);
      expect(await opened(2)).toEqual([
        at("branch:topic"),
        at(`worktree:${dir}`),
      ]);
    } finally {
      server.kill();
      rmSync(config, { recursive: true, force: true });
      rmSync(bin, { recursive: true, force: true });
    }
  }
);
