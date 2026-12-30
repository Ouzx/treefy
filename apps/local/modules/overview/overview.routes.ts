import type { About } from "../../app/types";
import { fail, message } from "../../shared/http";
import type { Ask } from "../../shared/http";
import { io } from "../../shared/io";
import { linkedRepos } from "../../shared/links";
import { keep } from "../repos/keep";
import type { Repo, Served } from "../repos/repo";
import { aboutOf, prCounts } from "./about";
import type { Counted } from "./about";

/** How long gh's count of the PRs is kept: an agent committing fast asks for the rest again and again, GitHub's count once a minute. */
const COUNTED = 60_000;

/** Each repo's about, kept as a project is: answered at once from the last, a build behind it. */
const kept = new WeakMap<Repo, ReturnType<typeof keep<About>>>();

/** What Overview tells of a repo beyond its tree docs (about.ts#aboutOf). */
export async function overviewRoutes(
  { req, url, q }: Ask,
  repo: Repo,
  { repos, gh }: Served
): Promise<Response | undefined> {
  if (`${req.method} ${url.pathname}` !== "GET /api/about") {
    return undefined;
  }
  let about = kept.get(repo);
  if (!about) {
    let counted: {
      at: number;
      prs: Map<string, Promise<Counted | null | undefined>>;
    } = { at: 0, prs: new Map() };
    const build = async () => {
      if (Date.now() - counted.at > COUNTED) {
        counted = { at: Date.now(), prs: new Map() };
      }
      const { prs } = counted;
      return aboutOf(io, repo.top, {
        prs: (dir) => {
          const count = prs.get(dir) ?? prCounts(gh, dir);
          prs.set(dir, count);
          return count;
        },
        linked: linkedRepos(await repo.store()),
        served: (top) => [...repos].find(([, r]) => r.top === top)?.[0],
      });
    };
    about = keep(build, 0, undefined, async () => {
      const places = await repo.places();
      // The count of the PRs read again once it is due; the repos linked, and the ones served, which it names
      return Date.now() - counted.at <= COUNTED && places
        ? `${places} ${JSON.stringify([linkedRepos(await repo.store()), [...repos.keys()]])}`
        : undefined;
    });
    kept.set(repo, about);
  }
  try {
    return await about.answer(q);
  } catch (e) {
    return fail(500, `the repo wasn't read: ${message(e)}`);
  }
}
