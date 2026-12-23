import type { Ask } from "../../shared/http";
import { tasksSaid } from "../../shared/tasks";
import type { Repo } from "../repos/repo";

/** What the agents here say of their work, for the merge order, and the branches linked into one task (ADR-139): files alone, read anew each ask. */
export const tasksRoutes = async (
  { req, url }: Ask,
  repo: Repo
): Promise<Response | undefined> =>
  `${req.method} ${url.pathname}` === "GET /api/tasks"
    ? Response.json(tasksSaid(await repo.store()))
    : undefined;
