import { fail, message } from "../../shared/http";
import type { Ask } from "../../shared/http";
import { aloneTask, joinTask } from "../../shared/tasks";
import type { Repo } from "../repos/repo";

/** The work here as tasks (tasks.ts#tasksOf), how far a read of them is, and two branch names made one task, or apart again. */
export async function tasksRoutes(
  { req, url, q }: Ask,
  repo: Repo
): Promise<Response | undefined> {
  if (url.pathname !== "/api/tasks") {
    return undefined;
  }
  if (req.method === "GET") {
    if (q("far")) {
      return Response.json(repo.far());
    }
    try {
      return await repo.tasks.answer(q("after"), q("again") === "1");
    } catch (e) {
      return fail(500, `the tasks weren't read: ${message(e)}`);
    }
  }
  if (req.method !== "POST") {
    return undefined;
  }
  const body = ((await req.json().catch(() => undefined)) ?? {}) as Record<
    string,
    unknown
  >;
  const names = new Set(
    (await repo.project.now()).entries.flatMap((e) =>
      e.target.kind === "branch" ? [e.target.name] : []
    )
  );
  const { branch, with: other } = body;
  const known = (x: unknown): x is string =>
    typeof x === "string" && names.has(x);
  if (
    !known(branch) ||
    (other !== undefined && !known(other)) ||
    Object.keys(body).some((k) => k !== "branch" && k !== "with")
  ) {
    return fail(
      400,
      'send {"branch": <a branch here>, "with": <the branch whose task it is part of>}, or "branch" alone to make it a task of its own'
    );
  }
  const store = await repo.store();
  try {
    if (known(other)) {
      joinTask(store, branch, other);
    } else {
      aloneTask(store, branch);
    }
  } catch (e) {
    return fail(400, message(e));
  }
  return Response.json({ branch, ...(known(other) && { with: other }) });
}
