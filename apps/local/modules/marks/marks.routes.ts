import { merged } from "../../app/types";
import type { ReviewChange, Reviewed } from "../../app/types";
import { safe } from "../../shared/data";
import { fail, ISO } from "../../shared/http";
import type { Ask } from "../../shared/http";
import { changeReviewed, reviewed, saveReviewed } from "../../shared/notes";
import type { Repo } from "../repos/repo";

/**
 * Why a request's body is no change to an entry's review, or with `merge` no entries' reviews to merge in, by entry; undefined when it
 * is one: no key it doesn't know, each of its type and in its bounds, a file a path in the repo.
 */
function reviewFlaw(x: unknown, merge: boolean): string | undefined {
  const object = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v);
  const string = (v: unknown, max = 5000): v is string =>
    typeof v === "string" && v.length <= max;
  const only = (v: Record<string, unknown>, keys: string[]) =>
    Object.keys(v).every((k) => keys.includes(k));
  const date = (v: unknown) =>
    string(v) && ISO.test(v) && !Number.isNaN(Date.parse(v));
  const entry = (v: unknown) => string(v, 512) && v !== "";
  // Marks, as a list or the keys of what each remembers: at most 20,000, each 1 to 5,000 characters
  const marks = (v: unknown) => {
    const keys = Array.isArray(v) ? v : object(v) ? Object.keys(v) : [];
    return (
      (Array.isArray(v) || object(v)) &&
      keys.length <= 20_000 &&
      keys.every((k) => string(k) && k !== "")
    );
  };
  const remembers = (v: unknown) =>
    object(v) &&
    Object.values(v).every(
      (m) =>
        object(m) &&
        only(m, ["rev", "at", "file", "from", "lines", "whole", "gone"]) &&
        string(m.rev) &&
        date(m.at) &&
        [m.file, m.from].every(
          (p) => p === undefined || (string(p) && safe(p))
        ) &&
        (m.gone === undefined || m.gone === true) &&
        (m.lines === undefined ||
          (Array.isArray(m.lines) &&
            m.lines.every((l) => typeof l === "string"))) &&
        (m.whole === undefined || (Number.isInteger(m.whole) && +m.whole! > 0))
    );
  const sums = (v: unknown) =>
    v === undefined ||
    (object(v) &&
      marks(v) &&
      Object.values(v).every((s) => string(s) && /^[0-9a-f]{64}$/.test(s)));
  const answers = (v: unknown) =>
    object(v) &&
    Object.keys(v).length <= 20_000 &&
    Object.entries(v).every(([f, a]) => string(f, 20_000) && string(a, 20_000));
  const verdict = (v: unknown) =>
    object(v) &&
    only(v, ["kind", "rev", "at"]) &&
    (v.kind === "approved" || v.kind === "changes") &&
    string(v.rev) &&
    date(v.at);
  const seen = (v: unknown) =>
    object(v) && only(v, ["rev", "at"]) && string(v.rev) && date(v.at);
  /** The first check that fails says why, each run once those before it pass. */
  const first = (checks: [() => boolean, string][]) =>
    checks.find(([ok]) => !ok())?.[1];
  const MARKS = "marks are at most 20000, each 1 to 5000 characters";
  const MARKED =
    "what a mark remembers is {rev, at, file?, from?, lines?, whole?, gone?}: its revision, an ISO 8601 date and time, a path in the repo, the one it had before a rename, its lines, how many things its file held once read whole, true once you know the change holds it no more";
  const SUMS = "sums are {<mark>: the SHA-256 of what it's of, in hex}";
  const ANSWERS =
    "answers are {<flag>: <answer>}, at most 20000, each at most 20000 characters";
  const VERDICT =
    'a verdict is {kind, rev, at}: "approved" or "changes", its revision, an ISO 8601 date and time';
  const SEEN = "seen is {rev, at}: a revision, an ISO 8601 date and time";
  if (merge) {
    if (!object(x) || Object.keys(x).length > 20_000) {
      return 'send {"<entry>": {"marks", "marked", "answers", "sums"?, "verdict"?, "seen"?}}, at most 20000 entries';
    }
    for (const [e, v] of Object.entries(x)) {
      const r = v as Record<string, unknown>;
      const why = first([
        [() => entry(e), "an entry is 1 to 512 characters"],
        [
          () =>
            object(v) &&
            only(r, ["marks", "marked", "answers", "sums", "verdict", "seen"]),
          `${e} is {"marks", "marked", "answers", "sums"?, "verdict"?, "seen"?}`,
        ],
        [
          () => Array.isArray(r.marks) && marks(r.marks) && marks(r.marked),
          `${e}: ${MARKS}`,
        ],
        [() => remembers(r.marked), `${e}: ${MARKED}`],
        [() => answers(r.answers), `${e}: ${ANSWERS}`],
        [() => sums(r.sums), `${e}: ${SUMS}`],
        [
          () => r.verdict === undefined || verdict(r.verdict),
          `${e}: ${VERDICT}`,
        ],
        [() => r.seen === undefined || seen(r.seen), `${e}: ${SEEN}`],
      ]);
      if (why) {
        return why;
      }
    }
    return undefined;
  }
  const c = object(x) ? x : {};
  const keys = [
    "entry",
    "mark",
    "sums",
    "unmark",
    "answers",
    "verdict",
    "seen",
  ];
  return first([
    [() => object(x), "a change is a JSON object"],
    [
      () => only(c, keys),
      `a change has no ${Object.keys(c)
        .filter((k) => !keys.includes(k))
        .join(", ")}`,
    ],
    [() => entry(c.entry), "entry is 1 to 512 characters"],
    [
      () => Object.keys(c).length > 1,
      "a change says what changes: mark, unmark, answers, verdict or seen",
    ],
    [
      () => c.mark === undefined || (object(c.mark) && marks(c.mark)),
      `mark is {<mark>: what it remembers}: ${MARKS}`,
    ],
    [() => c.mark === undefined || remembers(c.mark), MARKED],
    [() => sums(c.sums), SUMS],
    [
      () =>
        c.unmark === undefined || (Array.isArray(c.unmark) && marks(c.unmark)),
      `unmark is a list: ${MARKS}`,
    ],
    [() => c.answers === undefined || answers(c.answers), ANSWERS],
    [
      () => c.verdict === undefined || c.verdict === null || verdict(c.verdict),
      `${VERDICT}; null clears it`,
    ],
    [() => c.seen === undefined || seen(c.seen), SEEN],
  ]);
}

/** Your review of each entry, kept for every app, a workspace's and its inner repos' as one: read, changed, a browser's merged in. */
export async function marksRoutes(
  { req, url, q }: Ask,
  repo: Repo
): Promise<Response | undefined> {
  const { store } = repo;
  switch (`${req.method} ${url.pathname}`) {
    case "GET /api/marks": {
      const all = reviewed(await store(), await repo.path());
      const one = q("entry");
      return Response.json(one ? (all[one] ? { [one]: all[one] } : {}) : all);
    }
    case "POST /api/marks":
    case "POST /api/marks/merge": {
      const body: unknown = await req.json().catch(() => undefined);
      const merge = url.pathname === "/api/marks/merge";
      const why = reviewFlaw(body, merge);
      if (why) {
        return fail(400, why);
      }
      const [at, path] = [await store(), await repo.path()];
      if (!merge) {
        const c = body as ReviewChange;
        return Response.json({
          [c.entry]: changeReviewed(at, path, c)[c.entry],
        });
      }
      return Response.json(
        saveReviewed(at, path, (now) => {
          const next = { ...now };
          for (const [e, r] of Object.entries(
            body as Record<string, Reviewed>
          )) {
            next[e] = merged(now[e], r);
          }
          return next;
        })
      );
    }
  }
  return undefined;
}
