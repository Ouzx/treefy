import {
  chmodSync,
  closeSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import {
  branch,
  commit,
  git,
  repo,
  scratch,
  write,
} from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import { binaryMark, IMAGE_CAP } from "../../app/types";
import type { Commit, Note } from "../../app/types";
import { start, JOB, SEND, NOTE, fixture, other } from "../../shared/fixture";

describe("API", () => {
  test("/api/file: the working tree, or one side of a review, as text", async () => {
    const dir = fixture();
    const { get } = await start(dir);
    const read = async (query: string) => {
      const r = await get(`/api/file?${query}`);
      return [r.status, r.headers.get("content-type"), await r.text()];
    };
    const TEXT = "text/plain; charset=utf-8";
    expect(await read("path=src/job.ts")).toEqual([200, TEXT, "on disk\n"]);
    expect(
      await read("path=src/job.ts&entry=branch:wt/send&side=base")
    ).toEqual([200, TEXT, JOB]);
    expect(
      await read("path=src/job.ts&entry=branch:wt/send&side=head")
    ).toEqual([200, TEXT, SEND]);
    expect(
      await read(
        `path=src/job.ts&entry=${encodeURIComponent(`worktree:${dir}`)}&side=head`
      )
    ).toEqual([200, TEXT, "on disk\n"]);
    expect(await read("path=README.md&entry=branch:wt/send&side=head")).toEqual(
      [404, "application/json", '{"error":"no file README.md"}']
    );
    expect((await get("/api/file?path=src/none.ts")).status).toBe(404);
    // Asked whether it is there, as the app does: none is an answer, no error for the console
    expect((await get("/api/file?path=src/none.ts&maybe=1")).status).toBe(204);
  });

  test("/api/file: a path with no folder, missing, is no linked repo's: a repo beside the project named as the path less its last letter isn't linked", async () => {
    const around = scratch();
    const made = (path: string) => (mkdirSync(path, { recursive: true }), path);
    const dir = repo({ "src/job.ts": JOB }, made(join(around, "shop")));
    git(dir, "checkout", "-qb", "wt/pay");
    commit(dir, { "src/job.ts": SEND });
    const web = repo({ "a.md": "a\n" }, made(join(around, "web")));
    git(web, "worktree", "add", "-qb", "wt/pay", join(around, "wt-web-pay"));
    const { get, json } = await start(dir);
    expect(
      (await get("/api/file?path=webs&entry=branch:wt/pay&side=head")).status
    ).toBe(404);
    expect((await json("/api/linked")).repos).toEqual({});
  });

  test("/api/file: a binary file's bytes never go out, only its size behind the binary mark", async () => {
    const dir = fixture();
    writeFileSync(
      `${dir}/logo.png`,
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 1, 2])
    );
    const { get } = await start(dir);
    expect(await (await get("/api/file?path=logo.png")).text()).toBe(
      binaryMark(8)
    );
  });

  test("/api/image: an image's bytes behind the run's key, its own type, nosniff, no script even in an SVG; capped; images only", async () => {
    const dir = fixture();
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 1, 2]);
    writeFileSync(`${dir}/logo.png`, png);
    writeFileSync(
      `${dir}/mark.svg`,
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
    );
    writeFileSync(`${dir}/big.webp`, Buffer.alloc(IMAGE_CAP + 1));
    const { get } = await start(dir);
    const r = await get("/api/image?path=logo.png");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/png");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("content-security-policy")).toContain(
      "default-src 'none'"
    );
    expect(r.headers.get("content-security-policy")).toContain("sandbox");
    expect(Buffer.from(await r.arrayBuffer())).toEqual(png);
    const s = await get("/api/image?path=mark.svg");
    expect(s.headers.get("content-type")).toBe("image/svg+xml");
    expect(s.headers.get("content-security-policy")).not.toContain(
      "script-src"
    );
    expect(s.headers.get("x-content-type-options")).toBe("nosniff");
    // Its side of a review, as /api/file reads it
    expect(
      (await get("/api/image?path=logo.png&entry=branch:wt/send&side=head"))
        .status
    ).toBe(404);
    expect((await get("/api/image?path=big.webp")).status).toBe(413);
    expect((await get("/api/image?path=src/job.ts")).status).toBe(415);
    expect((await get("/api/image?path=none.png")).status).toBe(404);
    expect((await get("/api/image?path=../logo.png")).status).toBe(400);
    expect(
      (await get("/api/image?path=logo.png", { authorization: "" })).status
    ).toBe(401);
  });

  test("/api/launch: a file of a repo it serves opens in the OS's default app; only JSON, only a real path inside the repo", async () => {
    const dir = fixture();
    const outside = write(scratch(), { "key.txt": "secret\n" });
    symlinkSync(`${outside}/key.txt`, `${dir}/key-link.txt`);
    symlinkSync(outside, `${dir}/out`);
    mkdirSync(`${dir}/docs/pics`, { recursive: true });
    writeFileSync(`${dir}/docs/pics/plan.pdf`, "%PDF-1.7\n");
    symlinkSync(`${dir}/docs/pics/plan.pdf`, `${dir}/plan-link.pdf`);
    const opened: string[] = [];
    const { send } = await start(dir, { launch: (p) => opened.push(p) });
    const launch = (body: unknown, type = "application/json") =>
      send("POST", "/api/launch", JSON.stringify(body), {
        "content-type": type,
      });
    const real = realpathSync(dir);
    expect((await launch({ path: "docs/pics/plan.pdf" })).status).toBe(200);
    // A link that stays inside opens the file it names
    expect((await launch({ path: "plan-link.pdf" })).status).toBe(200);
    expect(opened).toEqual([
      `${real}/docs/pics/plan.pdf`,
      `${real}/docs/pics/plan.pdf`,
    ]);
    // Out of the repo, by a link to a file or a folder, by .., by an absolute path, a folder or no file: refused, nothing opened
    for (const path of [
      "key-link.txt",
      "out/key.txt",
      "../x",
      `${outside}/key.txt`,
      "docs",
      "none.pdf",
    ]) {
      expect((await launch({ path })).status, path).toBeGreaterThanOrEqual(400);
    }
    // A program or a script in the repo is never handed to the OS, which would run it
    writeFileSync(`${dir}/setup.exe`, "MZ\0\0");
    writeFileSync(`${dir}/run.sh`, "#!/bin/sh\n");
    for (const path of ["setup.exe", "run.sh"]) {
      expect((await launch({ path })).status, path).toBe(403);
    }
    expect(
      (await launch({ path: "docs/pics/plan.pdf" }, "text/plain")).status
    ).toBe(415);
    expect((await launch({ path: "docs/pics/plan.pdf", more: 1 })).status).toBe(
      400
    );
    expect(
      (await send("GET", "/api/launch?path=docs/pics/plan.pdf")).status
    ).toBe(404);
    // No key, no open
    expect(
      (
        await send(
          "POST",
          "/api/launch",
          JSON.stringify({ path: "docs/pics/plan.pdf" }),
          {
            "content-type": "application/json",
            authorization: "",
          }
        )
      ).status
    ).toBe(401);
    expect(opened).toHaveLength(2);
  });

  test("/api/launch: a worktree's review opens the file in that worktree's folder", async () => {
    const dir = fixture();
    const wt = `${dir}/worktrees/wt-x`;
    git(dir, "worktree", "add", "-q", "-b", "wt/x", wt);
    writeFileSync(`${wt}/sheet.xlsx`, Buffer.from([0x50, 0x4b, 3, 4, 0]));
    const opened: string[] = [];
    const { send } = await start(dir, { launch: (p) => opened.push(p) });
    const r = await send(
      "POST",
      "/api/launch",
      JSON.stringify({ path: "sheet.xlsx", entry: `worktree:${wt}` }),
      { "content-type": "application/json" }
    );
    expect(r.status).toBe(200);
    expect(opened).toEqual([`${realpathSync(wt)}/sheet.xlsx`]);
  });

  test("/api/log: the commits that changed a path", async () => {
    const dir = fixture();
    const { json } = await start(dir);
    expect(
      (await json("/api/log?path=src/job.ts")).map(
        (c: { subject: string }) => c.subject
      )
    ).toEqual(["base"]);
    expect(
      (await json("/api/log?path=README.md")).map(
        (c: { subject: string }) => c.subject
      )
    ).toEqual(["readme"]);
  });

  test("/api/log: a submodule's file, by its path from the top, and each of its commits opens as a review", async () => {
    const dir = fixture();
    git(dir, "submodule", "add", "-q", other(), "lib");
    const rev = commit(`${dir}/lib`, { "src/mail.ts": "sent\n" }, "sent");
    const { json } = await start(dir);
    const log = (await json("/api/log?path=lib/src/mail.ts")) as Commit[];
    expect(log.map((c) => c.subject)).toEqual(["sent", "base"]);
    expect(log[0]!.rev).toBe(rev);
    const { files } = await json(`/api/review?entry=commit:${rev}`);
    expect(files.map((f: { path: string }) => f.path)).toEqual([
      "lib/src/mail.ts",
    ]);
  });
});

describe("suggestions applied", () => {
  const ask = (
    send: Awaited<ReturnType<typeof start>>["send"],
    body: unknown,
    headers: Record<string, string> = { "content-type": "application/json" }
  ) =>
    send(
      "POST",
      "/api/suggestion",
      typeof body === "string" ? body : JSON.stringify(body),
      headers
    );
  const suggestion = (
    id: string,
    entry: string,
    more: Partial<Note> = {}
  ): Note => ({
    ...NOTE,
    id,
    entry,
    at: { file: "src/job.ts", lines: [2, 2] },
    suggest: {
      from: "  return batch.length",
      to: "  if (!batch.length) return 0\n  return batch.length",
    },
    ...more,
  });

  test("POST /api/suggestion applies a note's suggestion to its worktree's file, and undo takes it back; each only while the lines read as it expects", async () => {
    const dir = repo({ "src/job.ts": JOB });
    write(dir, { "src/other.ts": "more\n" });
    const { send, post } = await start(dir);
    await post(suggestion("n-sug", `worktree:${dir}`));
    const r = await ask(send, { id: "n-sug" });
    expect([r.status, readFileSync(`${dir}/src/job.ts`, "utf-8")]).toEqual([
      200,
      JOB.replace(
        "  return batch.length\n",
        "  if (!batch.length) return 0\n  return batch.length\n"
      ),
    ]);
    // Applied: line 2 no longer reads as it did, so it isn't applied twice
    expect((await ask(send, { id: "n-sug" })).status).toBe(409);
    expect((await ask(send, { id: "n-sug", undo: true })).status).toBe(200);
    expect(readFileSync(`${dir}/src/job.ts`, "utf-8")).toBe(JOB);
    expect((await ask(send, { id: "n-sug", undo: true })).status).toBe(409);
    expect(readFileSync(`${dir}/src/job.ts`, "utf-8")).toBe(JOB);
  });

  test("a suggestion to a CRLF file keeps the file's own line endings, applied and taken back, its last line's too", async () => {
    const crlf = JOB.replaceAll("\n", "\r\n");
    const dir = repo({ "src/job.ts": crlf });
    const { send, post } = await start(dir);
    // As the page reads it, the lines without their \r; and as an older page kept them, with it
    await post(suggestion("n-lf", `worktree:${dir}`));
    await post(
      suggestion("n-cr", `worktree:${dir}`, {
        at: { file: "src/job.ts", lines: [3, 3] },
        suggest: { from: "}\r", to: "}\n// sent" },
      })
    );
    const want = crlf.replace(
      "  return batch.length\r\n",
      "  if (!batch.length) return 0\r\n  return batch.length\r\n"
    );
    expect((await ask(send, { id: "n-lf" })).status).toBe(200);
    expect(readFileSync(`${dir}/src/job.ts`, "utf-8")).toBe(want);
    expect((await ask(send, { id: "n-lf", undo: true })).status).toBe(200);
    expect(readFileSync(`${dir}/src/job.ts`, "utf-8")).toBe(crlf);
    expect((await ask(send, { id: "n-cr" })).status).toBe(200);
    expect(readFileSync(`${dir}/src/job.ts`, "utf-8")).toBe(
      crlf.replace("}\r\n", "}\r\n// sent\r\n")
    );
    expect((await ask(send, { id: "n-cr", undo: true })).status).toBe(200);
    expect(readFileSync(`${dir}/src/job.ts`, "utf-8")).toBe(crlf);
    // A last line with no line end gets none
    writeFileSync(`${dir}/src/job.ts`, crlf.slice(0, -2));
    expect((await ask(send, { id: "n-cr" })).status).toBe(200);
    expect(readFileSync(`${dir}/src/job.ts`, "utf-8")).toBe(
      `${crlf.slice(0, -2)}\r\n// sent`
    );
  });

  test("a file that isn't UTF-8 is refused, not written back as UTF-8: its other lines' bytes stay as they are", async () => {
    // Latin-1: é and ï are one byte each, which UTF-8 would read as U+FFFD and write as three
    const latin = Buffer.from(JOB.replace("{", "{ // café, naïve"), "latin1");
    const dir = repo({ "src/job.ts": JOB });
    writeFileSync(`${dir}/src/job.ts`, latin);
    const { send, post } = await start(dir);
    await post(suggestion("n-latin", `worktree:${dir}`));
    const r = await ask(send, { id: "n-latin" });
    expect([r.status, await r.json()]).toEqual([
      400,
      { error: "src/job.ts is not UTF-8: apply it by hand" },
    ]);
    expect(readFileSync(`${dir}/src/job.ts`).equals(latin)).toBe(true);
  });

  test("a suggestion that only adds lines after the ones it names is applied once: a second press, or a second undo of one that takes lines away, writes nothing", async () => {
    const dir = repo({ "src/job.ts": JOB });
    const { send, post } = await start(dir);
    await post(
      suggestion("n-add", `worktree:${dir}`, {
        suggest: {
          from: "  return batch.length",
          to: "  return batch.length\n  // sent",
        },
      })
    );
    await post(
      suggestion("n-cut", `worktree:${dir}`, {
        at: { file: "src/job.ts", lines: [1, 2] },
        suggest: {
          from: "export function send(batch: string[]) {\n  return batch.length",
          to: "export function send(batch: string[]) {",
        },
      })
    );
    const added = JOB.replace(
      "  return batch.length\n",
      "  return batch.length\n  // sent\n"
    );
    expect((await ask(send, { id: "n-add" })).status).toBe(200);
    const again = await ask(send, { id: "n-add" });
    expect([again.status, await again.json()]).toEqual([
      409,
      { error: "src/job.ts:2 already holds the suggestion" },
    ]);
    expect(readFileSync(`${dir}/src/job.ts`, "utf-8")).toBe(added);
    expect((await ask(send, { id: "n-add", undo: true })).status).toBe(200);
    expect(readFileSync(`${dir}/src/job.ts`, "utf-8")).toBe(JOB);
    // Taken back, a suggestion that takes lines away puts them back once
    expect((await ask(send, { id: "n-cut" })).status).toBe(200);
    expect((await ask(send, { id: "n-cut", undo: true })).status).toBe(200);
    const twice = await ask(send, { id: "n-cut", undo: true });
    expect([twice.status, await twice.json()]).toEqual([
      409,
      { error: "src/job.ts:1 already reads as before the suggestion" },
    ]);
    expect(readFileSync(`${dir}/src/job.ts`, "utf-8")).toBe(JOB);
  });

  test("a suggestion is written into its file whole or not at all: its mode kept, and through a link to the file it names in this workspace, the link kept", async () => {
    const dir = repo({ "src/job.ts": JOB, "run.sh": "#!/bin/sh\necho hi\n" });
    chmodSync(`${dir}/run.sh`, 0o775);
    symlinkSync("job.ts", `${dir}/src/link.ts`);
    const { send, post } = await start(dir);
    await post(
      suggestion("n-mode", `worktree:${dir}`, {
        at: { file: "run.sh", lines: [2, 2] },
        suggest: { from: "echo hi", to: "echo hello" },
      })
    );
    await post(
      suggestion("n-link", `worktree:${dir}`, {
        at: { file: "src/link.ts", lines: [2, 2] },
      })
    );
    // The file as it was is never cut short on the way, as a full disk would leave it: who has it open still reads it all
    const was = openSync(`${dir}/run.sh`, "r");
    expect([
      (await ask(send, { id: "n-mode" })).status,
      readFileSync(`${dir}/run.sh`, "utf-8"),
      statSync(`${dir}/run.sh`).mode & 0o777,
      readFileSync(was, "utf-8"),
      readdirSync(dir),
    ]).toEqual([
      200,
      "#!/bin/sh\necho hello\n",
      0o775,
      "#!/bin/sh\necho hi\n",
      [".git", "run.sh", "src"],
    ]);
    closeSync(was);
    expect((await ask(send, { id: "n-link" })).status).toBe(200);
    expect([
      lstatSync(`${dir}/src/link.ts`).isSymbolicLink(),
      readFileSync(`${dir}/src/job.ts`, "utf-8"),
    ]).toEqual([
      true,
      JOB.replace(
        "  return batch.length\n",
        "  if (!batch.length) return 0\n  return batch.length\n"
      ),
    ]);
  });

  test("a link out of its worktree, or a path into git's own folder, through a link or named straight, is refused, and nothing is written there", async () => {
    const dir = repo({ "src/job.ts": JOB });
    const away = write(scratch(), { "job.ts": JOB });
    symlinkSync(`${away}/job.ts`, `${dir}/src/away.ts`);
    symlinkSync("../.git/config", `${dir}/src/config.ts`);
    // A linked worktree's .git is a file: where its git folder is
    const wt = `${scratch()}/wt-x`;
    git(dir, "worktree", "add", "-q", "-b", "wt/x", wt);
    const config = readFileSync(`${dir}/.git/config`, "utf-8");
    const pointer = readFileSync(`${wt}/.git`, "utf-8");
    const { send, post } = await start(dir);
    const hooks = { from: config.split("\n")[1]!, to: "\thooksPath = /tmp" };
    await post(
      suggestion("n-away", `worktree:${dir}`, {
        at: { file: "src/away.ts", lines: [2, 2] },
      })
    );
    await post(
      suggestion("n-git", `worktree:${dir}`, {
        at: { file: "src/config.ts", lines: [2, 2] },
        suggest: hooks,
      })
    );
    await post(
      suggestion("n-config", `worktree:${dir}`, {
        at: { file: ".git/config", lines: [2, 2] },
        suggest: hooks,
      })
    );
    await post(
      suggestion("n-pointer", `worktree:${wt}`, {
        at: { file: ".git", lines: [1, 1] },
        suggest: { from: pointer.trimEnd(), to: `gitdir: ${away}` },
      })
    );
    expect(
      await Promise.all(
        ["n-away", "n-git", "n-config", "n-pointer"].map(
          async (id) => (await ask(send, { id })).status
        )
      )
    ).toEqual([400, 400, 400, 400]);
    expect([
      readFileSync(`${away}/job.ts`, "utf-8"),
      readFileSync(`${dir}/.git/config`, "utf-8"),
      readFileSync(`${wt}/.git`, "utf-8"),
      lstatSync(`${dir}/src/away.ts`).isSymbolicLink(),
    ]).toEqual([JOB, config, pointer, true]);
  });

  test("a branch's suggestion goes to the worktree that has the branch out", async () => {
    const dir = repo({ "src/job.ts": JOB });
    const wt = `${scratch()}/wt-send`;
    git(dir, "worktree", "add", "-q", "-b", "wt/send", wt);
    commit(wt, { "README.md": "send\n" }, "send");
    const { send, post } = await start(dir);
    await post(suggestion("n-br", "branch:wt/send"));
    expect((await ask(send, { id: "n-br" })).status).toBe(200);
    expect([
      readFileSync(`${wt}/src/job.ts`, "utf-8"),
      readFileSync(`${dir}/src/job.ts`, "utf-8"),
    ]).toEqual([
      JOB.replace(
        "  return batch.length\n",
        "  if (!batch.length) return 0\n  return batch.length\n"
      ),
      JOB,
    ]);
  });

  test("refused: a note with no suggestion, one not there, a commit, a branch no worktree has out, and anything but JSON; nothing is written", async () => {
    const dir = repo({ "src/job.ts": JOB });
    const rev = commit(dir, { "README.md": "x\n" }, "readme");
    branch(dir, "wt/away", { "README.md": "away\n" });
    const { send, post } = await start(dir);
    await post({ ...NOTE, id: "n-plain", entry: `worktree:${dir}` });
    await post(suggestion("n-commit", `commit:${rev}`));
    await post(suggestion("n-away", "branch:wt/away"));
    await post(suggestion("n-ok", `worktree:${dir}`));
    expect(
      (await ask(send, { id: "n-ok" }, { "content-type": "text/plain" })).status
    ).toBe(415);
    expect(
      (
        await ask(
          send,
          { id: "n-ok" },
          { "content-type": "application/json", "Sec-Fetch-Site": "cross-site" }
        )
      ).status
    ).toBe(403);
    for (const bad of [
      "{",
      "[]",
      { id: 7 },
      { id: "n-ok", more: 1 },
      { id: "n-ok", undo: "yes" },
    ]) {
      expect([bad, (await ask(send, bad)).status]).toEqual([bad, 400]);
    }
    expect((await ask(send, { id: "nope" })).status).toBe(404);
    // A worktree of another repo on the machine is none of this one's
    const elsewhere = repo({ "src/job.ts": JOB });
    await post(suggestion("n-else", `worktree:${elsewhere}`));
    for (const id of ["n-plain", "n-commit", "n-away", "n-else"]) {
      expect([id, (await ask(send, { id })).status]).toEqual([id, 400]);
    }
    expect(readFileSync(`${elsewhere}/src/job.ts`, "utf-8")).toBe(JOB);
    expect(readFileSync(`${dir}/src/job.ts`, "utf-8")).toBe(JOB);
  });
});
