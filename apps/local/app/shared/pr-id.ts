// How a PR is named where only its id goes: a route, a note, a link. No branch's name holds a colon, as git has it, so the last one
// parts the repo from the name, and an id from before a workspace's repos were told apart reads as its own repo's

/** An id in its own repo (`pr:12`, `branch:wt/x`) as the workspace names it: with that repo's path, `pr:app:12`; the workspace's own as it is. */
export const idIn = (repo: string | undefined, id: string) =>
  repo ? id.replace(":", `:${repo}:`) : id;

/** An id in words, as a note or a place says it: `#12`, `app #12`, `branch wt/x`, `app branch wt/x`. */
export function idWords(id: string) {
  const parts = id.split(":");
  const name = parts.at(-1)!;
  const repo = parts.slice(1, -1).join(":").split("/").at(-1);
  return `${repo ? `${repo} ` : ""}${parts[0] === "pr" ? `#${name}` : `branch ${name}`}`;
}
