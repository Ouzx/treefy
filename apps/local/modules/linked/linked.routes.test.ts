import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  commit,
  git,
  repo,
  scratch,
  t,
  write,
} from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import { start, JOB, SEND, DOC, fixture } from "../../shared/fixture";

describe("linked repos", () => {
  const PAY = t("# Pay", "", "```tree", "Pay", "└── charge it", "```", "");

  test("/api/linked: GET gives the repos linked to the project and the folders at its top; POST links one by its name and path, as JSON; DELETE unlinks one; kept in the store's linked.json", async () => {
    const dir = fixture();
    const billing = repo({ "docs/pay.md": PAY });
    const { send, json } = await start(dir);
    const folders = ["docs", "src"];
    const dismissed: string[] = [];
    expect(await json("/api/linked")).toEqual({
      repos: {},
      folders,
      dismissed,
    });
    const link = (body: string, type = "application/json") =>
      send("POST", "/api/linked", body, { "content-type": type });
    const ok = await link(JSON.stringify({ name: "billing", path: billing }));
    expect([ok.status, await ok.json()]).toEqual([
      200,
      { repos: { billing }, folders, dismissed },
    ]);
    expect(await json("/api/linked")).toEqual({
      repos: { billing },
      folders,
      dismissed,
    });
    expect(
      JSON.parse(readFileSync(`${dir}/.git/treefy/linked.json`, "utf-8"))
    ).toEqual({ repos: { billing } });
    expect(
      (await link(JSON.stringify({ name: "x", path: billing }), "text/plain"))
        .status
    ).toBe(415);
    for (const bad of [
      "{}",
      "[]",
      JSON.stringify({ name: "a/b", path: billing }),
      JSON.stringify({ name: "x", path: "billing" }),
      JSON.stringify({ name: "x", path: scratch() }),
      JSON.stringify({ name: "x", path: billing, more: 1 }),
    ]) {
      expect([bad, (await link(bad)).status]).toEqual([bad, 400]);
    }
    expect((await send("DELETE", "/api/linked?name=billing")).status).toBe(204);
    expect((await send("DELETE", "/api/linked?name=billing")).status).toBe(404);
    expect(await json("/api/linked")).toEqual({
      repos: {},
      folders,
      dismissed,
    });
  });

  test("/api/linked/dismiss: a repo you don't have dismissed by its name, or brought back, as JSON; /api/linked/near: where repos by those names likely are", async () => {
    const around = scratch();
    const made = (path: string) => (mkdirSync(path, { recursive: true }), path);
    const dir = made(join(around, "shop"));
    repo({ "src/job.ts": JOB, "docs/job.md": DOC }, dir);
    const billing = repo({ "docs/pay.md": PAY }, made(join(around, "billing")));
    const { send, json } = await start(dir);
    const dismiss = (body: unknown, type = "application/json") =>
      send("POST", "/api/linked/dismiss", JSON.stringify(body), {
        "content-type": type,
      });
    const on = await dismiss({ name: "ledger", dismissed: true });
    expect([on.status, (await on.json()).dismissed]).toEqual([200, ["ledger"]]);
    expect((await json("/api/linked")).dismissed).toEqual(["ledger"]);
    expect(
      JSON.parse(readFileSync(`${dir}/.git/treefy/linked.json`, "utf-8"))
    ).toEqual({ dismissed: ["ledger"] });
    const off = await dismiss({ name: "ledger", dismissed: false });
    expect((await off.json()).dismissed).toEqual([]);
    for (const bad of [
      {},
      { name: "a/b", dismissed: true },
      { name: "x", dismissed: "yes" },
      { name: "x", dismissed: true, more: 1 },
    ]) {
      expect([bad, (await dismiss(bad)).status]).toEqual([bad, 400]);
    }
    expect(
      (await dismiss({ name: "x", dismissed: true }, "text/plain")).status
    ).toBe(415);
    expect(
      await json("/api/linked/near?name=billing&name=ledger&name=shop")
    ).toEqual({ billing });
    expect(await json("/api/linked/near")).toEqual({});
  });

  test("/api/file: a path whose first folder is another repo's reads it in its worktree on the review's branch, linked first with no press when it sits beside the project on that branch; /api/linked/auto links the docs' repos so", async () => {
    const around = scratch();
    const made = (path: string) => (mkdirSync(path, { recursive: true }), path);
    const dir = made(join(around, "shop"));
    repo({ "src/job.ts": JOB, "docs/job.md": DOC }, dir);
    git(dir, "checkout", "-qb", "wt/pay");
    commit(dir, { "src/job.ts": SEND });
    const billing = repo(
      { "src/lid.ts": "old\n" },
      made(join(around, "billing"))
    );
    const wt = join(around, "wt-billing-pay");
    git(billing, "worktree", "add", "-qb", "wt/pay", wt);
    writeFileSync(join(wt, "src/lid.ts"), "on the branch\n");
    const ledger = repo({ "a.md": "a\n" }, made(join(around, "ledger")));
    git(
      ledger,
      "worktree",
      "add",
      "-qb",
      "wt/pay",
      join(around, "wt-ledger-pay")
    );
    const { get, send, json } = await start(dir);
    const read = async (path: string, entry = "branch:wt/pay") => {
      const r = await get(
        `/api/file?path=${encodeURIComponent(path)}&entry=${encodeURIComponent(entry)}&side=head`
      );
      return [r.status, await r.text()];
    };
    expect(await read("billing/src/lid.ts")).toEqual([200, "on the branch\n"]);
    expect((await json("/api/linked")).repos).toEqual({ billing });
    // With no branch, the linked folder itself; a repo by no name beside, none
    expect(await (await get("/api/file?path=billing/src/lid.ts")).text()).toBe(
      "old\n"
    );
    expect((await read("nowhere/src/x.ts"))[0]).toBe(404);
    const auto = (body: unknown) =>
      send("POST", "/api/linked/auto", JSON.stringify(body), {
        "content-type": "application/json",
      });
    const ok = await auto({
      names: ["ledger", "nowhere"],
      entry: "branch:wt/pay",
    });
    expect([ok.status, await ok.json()]).toEqual([200, ["ledger"]]);
    expect((await json("/api/linked")).repos).toEqual({ billing, ledger });
    for (const bad of [
      {},
      { names: ["a/b"], entry: "branch:x" },
      { names: [] },
    ]) {
      expect([bad, (await auto(bad)).status]).toEqual([bad, 400]);
    }
  });

  test("a review reads a link into a linked repo there: linked from the app, each review is read again, a commit's kept one too", async () => {
    const billing = repo({ "docs/pay.md": PAY });
    const dir = repo({ "src/job.ts": JOB, "docs/job.md": DOC });
    const far = commit(
      dir,
      {
        "docs/job.md": DOC.replace(
          "send it → src/job.ts#send",
          "send it → src/job.ts#send ← see [[billing/docs/pay]]"
        ),
      },
      "far"
    );
    const { send, json } = await start(dir);
    const stale = async () =>
      (
        (await json(`/api/review?entry=commit:${far}`)).flags as {
          kind: string;
          text: string;
        }[]
      )
        .filter((f) => f.kind === "stale")
        .map((f) => f.text);
    expect(await stale()).toEqual([
      "docs/job.md › send it: [[billing/docs/pay]]: no tree doc billing/docs/pay",
    ]);
    await send(
      "POST",
      "/api/linked",
      JSON.stringify({ name: "billing", path: billing }),
      { "content-type": "application/json" }
    );
    expect(await stale()).toEqual([]);
    expect((await send("DELETE", "/api/linked?name=billing")).status).toBe(204);
    expect(await stale()).toHaveLength(1);
  });

  test("a commit's review reads the tree docs around it as their working trees hold them: its kept copy answers, with a build behind it", async () => {
    const billing = repo({ "README.md": "billing\n" });
    const dir = repo({ "src/job.ts": JOB, "docs/job.md": DOC });
    const far = commit(
      dir,
      {
        "docs/job.md": DOC.replace(
          "send it → src/job.ts#send",
          "send it → src/job.ts#send ← see [[billing/docs/pay]]"
        ),
      },
      "far"
    );
    const { send, get } = await start(dir);
    await send(
      "POST",
      "/api/linked",
      JSON.stringify({ name: "billing", path: billing }),
      { "content-type": "application/json" }
    );
    const url = `/api/review?entry=commit:${far}`;
    const stale = (r: { flags: { kind: string }[] }) =>
      r.flags.filter((f) => f.kind === "stale").length;
    expect(stale(await (await get(url)).json())).toBe(1);
    // The doc it links to written in the linked repo's working tree, no commit of this repo's moved
    write(billing, { "docs/pay.md": PAY });
    const kept = await get(url);
    const tag = kept.headers.get("x-treefy-kept");
    expect([stale(await kept.json()), tag]).toEqual([1, expect.any(String)]);
    const fresh = await get(`${url}&after=${encodeURIComponent(tag!)}`);
    expect([fresh.status, stale(await fresh.json())]).toEqual([200, 0]);
  });
});
