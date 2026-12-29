import { repo } from "@treefy/core/test/fixture";
import { expect, test } from "vitest";

import { start } from "../../shared/fixture";
import { saveTaskLine } from "../../shared/notes";
import { joinTask } from "../../shared/tasks";

test("GET /api/tasks: what the agents here say of their work, each branch its own, and the branches linked into one task", async () => {
  const dir = repo({ "a.ts": "a\n" });
  const { json } = await start(dir);
  expect(await json("/api/tasks")).toEqual({ lines: [], links: {} });
  const store = `${dir}/.git/treefy`;
  const line = {
    entry: "branch:wt/pour",
    says: "Tea pours slower.",
    after: ["wt/kettle"],
    repos: [],
    written: "2026-12-20T10:00:00.000Z",
  };
  saveTaskLine(store, line);
  joinTask(store, "wt/pour-docs", "wt/pour");
  expect(await json("/api/tasks")).toEqual({
    lines: [line],
    links: { "wt/pour-docs": "wt/pour" },
  });
});

test("PUT /api/tasks/title: a task named by the person, one name for all its branches, and with no words its agent's again", async () => {
  const dir = repo({ "a.ts": "a\n" });
  const { send } = await start(dir);
  joinTask(`${dir}/.git/treefy`, "wt/pour-docs", "wt/pour");
  const put = async (body: object) => {
    const r = await send("PUT", "/api/tasks/title", JSON.stringify(body), {
      "content-type": "application/json",
    });
    return [r.status, ((await r.json()) as { titles?: object }).titles];
  };
  expect(await put({ branch: "wt/pour-docs", title: " Slow pour " })).toEqual([
    200,
    { "wt/pour": "Slow pour" },
  ]);
  expect((await put({ branch: "wt/pour", title: "x".repeat(41) }))[0]).toBe(
    400
  );
  expect((await put({ title: "Slow pour" }))[0]).toBe(400);
  expect(await put({ branch: "wt/pour", title: "" })).toEqual([200, undefined]);
});
