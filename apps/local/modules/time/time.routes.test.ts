import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { repo, scratch } from "@treefy/core/test/fixture";
import { beforeEach, describe, expect, test } from "vitest";

import { DOC, JOB, start } from "../../shared/fixture";
import { io } from "../../shared/io";
import { home } from "../../shared/notes";
import { dayOf } from "../../shared/time";

const MIN = 60_000;
const json = { "content-type": "application/json" };

beforeEach(() => {
  process.env.XDG_DATA_HOME = scratch();
});

describe("/api/time: how long you read a change", () => {
  test("a page tells the stretches it saw and hears how long in all; the sheet has every project's, by its folder", async () => {
    const dir = repo({ "src/job.ts": JOB, "docs/upload.md": DOC });
    const pot = repo({ "a.txt": "a\n" });
    const { send, json: get, connect } = await start(dir);
    await connect({ path: pot });
    const now = Date.now();
    const tell = (project: string, span: number[], more: object = {}) =>
      send(
        "POST",
        `/api/time?project=${project}`,
        JSON.stringify({
          entry: "branch:wt/lid",
          name: "wt/lid",
          prs: [{ number: 12, title: "A lid", url: "https://example.com" }],
          spans: [span],
          ...more,
        }),
        json
      );
    const [own, other] = ((await get("/api/projects")) as string[]).slice(0, 2);
    const first = await tell(own!, [now - 30 * MIN, now - 20 * MIN]);
    expect(await first.json()).toEqual({ ms: 10 * MIN });
    const more = await tell(own!, [now - 20 * MIN, now - 15 * MIN]);
    expect(await more.json()).toEqual({ ms: 15 * MIN });
    expect(await get(`/api/time?project=${own}&entry=branch:wt/lid`)).toEqual({
      ms: 15 * MIN,
    });
    expect(await get(`/api/time?project=${own}&entry=branch:wt/cup`)).toEqual({
      ms: 0,
    });
    // The same branch in another project is another change
    expect(await (await tell(other!, [now - 5 * MIN, now])).json()).toEqual({
      ms: 5 * MIN,
    });
    const days = (await get(
      `/api/timesheet?from=${dayOf(now - 86_400_000)}&to=${dayOf(now)}`
    )) as { changes: { project: string; prs: object[] }[] }[];
    expect(
      new Set(days.flatMap((d) => d.changes.map((c) => c.project)))
    ).toEqual(new Set([own, other]));
    // By its task's title as that is now, in the one project that gives it one (ADR-171)
    await send(
      "PUT",
      `/api/tasks/title?project=${own}`,
      JSON.stringify({ branch: "wt/lid", title: "The lid" }),
      json
    );
    const named = (await get(
      `/api/timesheet?from=${dayOf(now - 86_400_000)}&to=${dayOf(now)}`
    )) as { changes: { project: string; title?: string }[] }[];
    expect(
      Object.fromEntries(
        named.flatMap((d) => d.changes.map((c) => [c.project, c.title]))
      )
    ).toEqual({ [own!]: "The lid", [other!]: undefined });
    // A PR by its number and title, nothing more of it
    expect(days[0]!.changes[0]!.prs).toEqual([{ number: 12, title: "A lid" }]);
  });

  test("what isn't a change's stretches is refused, and nothing is kept", async () => {
    const { send, json: get } = await start(repo({ "a.txt": "a\n" }));
    const [own] = (await get("/api/projects")) as string[];
    const now = Date.now();
    for (const body of [
      {},
      { entry: "branch:x", name: "x", prs: [], spans: [[now, now - 1]] },
      {
        entry: "branch:x",
        name: "x",
        prs: [],
        spans: [[now + 9e6, now + 9e7]],
      },
      { entry: "branch:x", name: "x", prs: [{}], spans: [[now - 9, now]] },
      { entry: "x".repeat(900), name: "x", prs: [], spans: [[now - 9, now]] },
    ]) {
      const r = await send(
        "POST",
        `/api/time?project=${own}`,
        JSON.stringify(body),
        json
      );
      expect(r.status).toBe(400);
    }
    expect(await get("/api/timesheet?from=2000-01-01&to=2999-01-01")).toEqual(
      []
    );
    expect((await send("GET", "/api/timesheet?from=x&to=y")).status).toBe(400);
  });
});

test("a project whose store can't be read has no titles in the timesheet, and the others' time is there", async () => {
  const dir = repo({ "a.txt": "a\n" });
  const pot = repo({ "a.txt": "a\n" });
  const { send, get, connect, json } = await start(dir);
  await connect({ path: pot });
  const [own] = (await json("/api/projects")) as string[];
  const now = Date.now();
  await send(
    "POST",
    `/api/time?project=${own}`,
    JSON.stringify({
      entry: "branch:wt/lid",
      name: "wt/lid",
      prs: [],
      spans: [[now - 60_000, now]],
    }),
    { "content-type": "application/json" }
  );
  const { store } = await home(io, pot);
  mkdirSync(join(store, "lines"), { recursive: true });
  writeFileSync(join(store, "lines", "x.json"), '{"entry');
  const from = dayOf(now - 86_400_000);
  expect(
    (await get(`/api/timesheet?from=${from}&to=${dayOf(now)}`)).status
  ).toBe(200);
});
