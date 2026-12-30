import type { Review } from "@treefy/core";
import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";

import { gitOf } from "../../shared/chips";
import { stats } from "../../shared/derive";
import { Branch, Commit, External, Folder } from "../../shared/icons";
import { PrMark } from "../../shared/PrMark";
import {
  allPrs,
  entryIn,
  filesOf,
  isWorkspace,
  prCalled,
  refOf,
  repoName,
  routeTo,
  standingOf,
} from "../../shared/prs";
import { plural } from "../../shared/util";
import { go, loadReview, project } from "../../store";
import type { Route } from "../../store";
import type { Pr } from "../../types";
import { Step } from "./Step";
import type { Frame, Git } from "./Step";

/** The most files a card names. */
const FEW = 5;

/** What a change does, small: its lines and its first files. */
const Changes = ({
  added,
  removed,
  files,
}: {
  added: number;
  removed: number;
  files: readonly string[];
}) => (
  <>
    <p class="num">
      <span class="plus">+{added.toLocaleString()}</span>{" "}
      <span class="minus">−{removed.toLocaleString()}</span>
      {files.length > 0 && ` in ${plural(files.length, "file")}`}
    </p>
    {files.length > 0 && (
      <ul class="files">
        {files.slice(0, FEW).map((f) => (
          <li key={f} title={f}>
            {f}
          </li>
        ))}
        {files.length > FEW && <li>and {files.length - FEW} more</li>}
      </ul>
    )}
  </>
);

/** The ways on, the only ones that leave the page. */
const Ways = ({ to, url }: { to?: Route; url?: string }) =>
  (to || url) && (
    <div class="ways">
      {to && (
        <button type="button" class="btn small" onClick={() => go(to)}>
          {to.view === "review" ? "Review it" : "Open it in PRs"}
        </button>
      )}
      {url && (
        <a
          class="btn small ghost"
          href={url}
          target="_blank"
          rel="noreferrer noopener"
        >
          On GitHub <External size={13} />
        </a>
      )}
    </div>
  );

const OfPr = ({ p, named }: { p: Pr; named?: boolean }) => (
  <>
    <h3>{p.title}</h3>
    <p>
      {named && `${refOf(p, true)} · `}
      {standingOf(p).words} · <span class="mono">{p.head}</span> →{" "}
      <span class="mono">{p.base}</span>
    </p>
    <Changes added={p.additions} removed={p.deletions} files={filesOf(p)} />
    <Ways to={routeTo(p)} url={p.url} />
  </>
);

/** A commit, by what the project lists of it and its review, read as the card opens. */
function OfCommit({ rev }: { rev: string }) {
  const [read, setRead] = useState<Review | string>();
  const entry = `commit:${rev}`;
  useEffect(() => {
    loadReview(entry).then(setRead, () =>
      setRead("No repo here has this commit.")
    );
  }, [entry]);
  const e = project.value!.entries.find(
    (x) => x.target.kind === "commit" && x.id.startsWith(entry)
  );
  if (typeof read === "string") {
    return <p>{read}</p>;
  }
  return (
    <>
      <h3>{e?.subject ?? `Commit ${rev.slice(0, 7)}`}</h3>
      {e?.author && <p>{e.author}</p>}
      {read ? (
        <Changes {...stats(read)} files={read.files.map((f) => f.path)} />
      ) : (
        <p class="faint">Reading what it changes…</p>
      )}
      <Ways to={{ view: "review", entry: e?.id ?? entry }} />
    </>
  );
}

function OfBranch({ name }: { name: string }) {
  const live = (p: Pr) => Number(p.state === "open" || p.state === "draft");
  // A fork's branch is its own, whatever its name
  const [pr, ...more] = allPrs.value
    .filter((p) => p.number && p.head === name && !p.fork)
    .sort((a, b) => live(b) - live(a));
  // One branch name in several repos is one change: the others are said too
  const others = more.filter((p) => p.repo !== pr!.repo);
  const entry = entryIn(project.value!, `branch:${name}`);
  if (pr) {
    return (
      <>
        <OfPr p={pr} named={others.length > 0} />
        {others.length > 0 && (
          <p>
            Also {others.map((p) => `${refOf(p, true)}, ${p.state}`).join("; ")}
          </p>
        )}
      </>
    );
  }
  return entry ? (
    <>
      <h3>{entry.subject ?? name}</h3>
      <p>
        {entry.stale === "merged"
          ? "Merged already"
          : "No pull request for it yet"}
        {entry.author && ` · ${entry.author}`}
      </p>
      <Ways to={{ view: "review", entry: entry.id }} />
    </>
  ) : (
    <p>No branch of that name is here: it may be merged and gone.</p>
  );
}

function OfRepo({ name }: { name: string }) {
  // By its page on GitHub, whoever's it is: a fork, or another's of that name, is another repo; with no page known, by its folder
  const { github, inner = {} } = project.value!;
  const at = Object.entries({ "": github, ...inner }).find(([path, page]) =>
    page && name.includes("/")
      ? page.toLowerCase().endsWith(`/${name.toLowerCase()}`)
      : repoName(path) === name.slice(name.lastIndexOf("/") + 1)
  )?.[0];
  const here = at !== undefined;
  const open = allPrs.value.filter(
    (p) =>
      here &&
      (p.repo ?? "") === at &&
      (p.state === "open" || p.state === "draft")
  );
  return (
    <>
      <h3>{name}</h3>
      <p>
        {here
          ? open.length
            ? `${plural(open.length, "pull request")} open`
            : "No pull request open"
          : "Not a repo of this project"}
      </p>
      <Ways
        url={
          /^[\w.-]+\/[\w.-]+$/.test(name)
            ? `https://github.com/${name}`
            : undefined
        }
      />
    </>
  );
}

/**
 * What a PR, a branch, a repo or a commit named in words is, right there (ADR-171): its title, how it stands and what it changes, from what's
 * read already; a press on one of its ways is the second step, which leaves the page.
 */
export function InGit({ s, ...frame }: Frame & { s: Git }) {
  const c = gitOf(s.git);
  const pr = c?.is === "pr" ? prCalled(s.git) : undefined;
  const name = s.git.slice(s.git.indexOf("#") + 1);
  const [icon, called, body]: ComponentChildren[] = pr
    ? [
        <PrMark prs={[pr]} size={14} />,
        refOf(pr, isWorkspace()),
        <OfPr p={pr} />,
      ]
    : c?.is === "branch"
      ? [<Branch size={14} />, name, <OfBranch name={name} />]
      : c?.is === "commit"
        ? [
            <Commit size={14} />,
            `commit ${name.slice(0, 7)}`,
            <OfCommit rev={name} />,
          ]
        : c?.is === "repo"
          ? [<Folder size={14} />, "repo", <OfRepo name={name} />]
          : [
              null,
              s.git,
              <p>
                This pull request isn't among the ones read here, or more than
                one repo has its number.
              </p>,
            ];
  return (
    <Step
      title={
        <span class="pk-f">
          {icon}
          <b>{called}</b>
        </span>
      }
      {...frame}
    >
      <div class="pk-git">{body}</div>
    </Step>
  );
}
