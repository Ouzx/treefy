import { titleOfTask } from "@treefy/core";

import type { Span } from "../../app/shared/stretches";
import type { Timed, TimedDay } from "../../app/types";
import { fail, message } from "../../shared/http";
import type { Ask } from "../../shared/http";
import { tasksSaid } from "../../shared/tasks";
import { addTime, sheet, timeOf } from "../../shared/time";
import type { Served } from "../repos/repo";

const DAY = /^\d{4}-\d\d-\d\d$/;
const words = (v: unknown, most: number): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= most;

/** What a page tells: a change by its name and PRs, and the stretches it was read in; undefined for anything else. */
function told(body: unknown) {
  const { entry, name, prs, spans } = (body ?? {}) as Record<string, unknown>;
  const pr = (x: unknown): Timed["prs"][number] | undefined => {
    const { number, title, repo } = (x ?? {}) as Record<string, unknown>;
    return Number.isInteger(number) && words(title, 500)
      ? { number: number as number, title, ...(words(repo, 300) && { repo }) }
      : undefined;
  };
  if (
    !words(entry, 500) ||
    !words(name, 500) ||
    !Array.isArray(prs) ||
    prs.length > 50 ||
    !Array.isArray(spans) ||
    spans.length > 500 ||
    !spans.every((s) => Array.isArray(s) && s.length === 2)
  ) {
    return undefined;
  }
  const named = prs.map(pr);
  return named.every((p) => p !== undefined)
    ? { entry, name, prs: named, spans: spans as unknown as Span[] }
    : undefined;
}

/** The days with what each change's task is called now, as the merge order has it; one of a project no longer served has none (ADR-171). */
async function withTitles(
  days: TimedDay[],
  repos: Served["repos"]
): Promise<TimedDay[]> {
  const said = new Map(
    await Promise.all(
      [...repos.values()].map(
        // A project that can't be read, its folder gone or a file of its store cut off, has none, and the others' time is there
        async (r) =>
          [
            r.top,
            await r
              .store()
              .then(tasksSaid)
              .catch(() => undefined),
          ] as const
      )
    )
  );
  return days.map((d) => ({
    ...d,
    changes: d.changes.map((c) => {
      const all = said.get(c.top);
      const branch = /^branch:(.+)$/.exec(c.entry)?.[1];
      const title = all && branch && titleOfTask(all, branch);
      return title ? { ...c, title } : c;
    }),
  }));
}

/**
 * How long you read each change (ADR-162), kept on this computer alone: told by the page as you read, asked for one change, or a
 * sheet of days for every project's.
 */
export async function timeRoutes(
  { req, url, q }: Ask,
  { repos }: Served
): Promise<Response | undefined> {
  const route = `${req.method} ${url.pathname}`;
  if (route === "GET /api/timesheet") {
    return DAY.test(q("from")) && DAY.test(q("to"))
      ? Response.json(await withTitles(sheet(q("from"), q("to")), repos))
      : fail(400, "from and to are days, as 2026-12-25");
  }
  if (route !== "GET /api/time" && route !== "POST /api/time") {
    return undefined;
  }
  const project = q("project");
  const top = repos.get(project)?.top;
  if (!top) {
    return fail(404, `no project ${project}`);
  }
  if (req.method === "GET") {
    return Response.json({ ms: timeOf(top, q("entry")) });
  }
  const said = told(await req.json().catch(() => undefined));
  if (!said) {
    return fail(400, "send a change's entry, name, prs and spans");
  }
  const { spans, ...change } = said;
  try {
    addTime({ project, top, ...change }, spans);
  } catch (e) {
    return fail(400, message(e));
  }
  return Response.json({ ms: timeOf(top, change.entry) });
}
