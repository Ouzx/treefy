import type { Tasks } from "../../app/types";
import type { Ask } from "../../shared/http";
import { taskLines } from "../../shared/notes";
import { joined } from "../../shared/tasks";
import type { Repo } from "../repos/repo";

/** What the agents here say of their work, for the merge order, and the branches linked into one task (ADR-139): files alone, read anew each ask. */
export async function tasksRoutes(
  { req, url }: Ask,
  repo: Repo
): Promise<Response | undefined> {
  if (`${req.method} ${url.pathname}` !== "GET /api/tasks") {
    return undefined;
  }
  const store = await repo.store();
  return Response.json({
    lines: taskLines(store),
    links: joined(store),
  } satisfies Tasks);
}
