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
