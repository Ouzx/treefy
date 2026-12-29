import { fail, message } from "../../shared/http";
import type { Ask } from "../../shared/http";
import { nameTask, tasksSaid } from "../../shared/tasks";
import type { Repo } from "../repos/repo";

/**
 * What the agents here say of their work, for the merge order, and the branches linked into one task (ADR-139): files alone, read anew
 * each ask; and a task named by the person, which wins over an agent's title, or with no words is the agent's again (ADR-171).
 */
export async function tasksRoutes(
  { req, url }: Ask,
  repo: Repo
): Promise<Response | undefined> {
  const route = `${req.method} ${url.pathname}`;
  if (route === "GET /api/tasks") {
    return Response.json(tasksSaid(await repo.store()));
  }
  if (route !== "PUT /api/tasks/title") {
    return undefined;
  }
  const { branch, title } = ((await req.json().catch(() => undefined)) ??
    {}) as Record<string, unknown>;
  if (typeof branch !== "string" || !branch || typeof title !== "string") {
    return fail(400, "send a branch and its title");
  }
  const store = await repo.store();
  try {
    nameTask(store, branch, title);
  } catch (e) {
    return fail(400, message(e));
  }
  return Response.json(tasksSaid(store));
}
