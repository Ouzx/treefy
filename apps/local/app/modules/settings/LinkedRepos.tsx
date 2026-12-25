import { computed, effect, signal } from "@preact/signals";
import { resolveLink } from "@treefy/core";

import { ChevronRight, Link } from "../../shared/icons";
import { linkedDocs, openDoc, peek } from "../../shared/named";
import {
  changed,
  changes,
  go,
  name,
  names,
  open,
  project,
  route,
  settingsOpen,
  src,
  toast,
} from "../../store";
import type { Route } from "../../store";
import type { Linked, Project } from "../../types";
import { entryFor, toLink, whereTo } from "./linked";
import type { Where } from "./linked";

// The repos linked to the project open (apps/local/shared/links.ts): a wikilink whose first folder is one's name opens that repo's doc,
// and the repos its docs link into that aren't linked are counted once, for Settings to link. One whose first folder is the
// project's own name opens its doc here. A snapshot has no server, so its links stay as they are

/** The repos linked to the project open, and the folders at its top, as the server read them last; none in a snapshot. */
export const linked = signal<(Linked & { project: string }) | undefined>(
  undefined
);
/** Which repos are linked and to what folders, as one text: the same while they are, however often it's read. */
export const links = computed(() => JSON.stringify(linked.value?.repos));
/**
 * Settings asked to open at Linked repos: at a repo to link, by its name, as a link into it asks, or "" at the list, as the badges
 * and the Overview's notice ask.
 */
export const askLink = signal<string | undefined>(undefined);
/** Opens Settings at Linked repos, at a repo by its name, else at the list. */
export const goLink = (repo = "") => {
  askLink.value = repo;
  settingsOpen.value = true;
};

/** Reads them for the project open. */
export async function loadLinked() {
  const at = name.value;
  const s = src.value;
  if (!(at && s?.linked)) {
    return;
  }
  try {
    const l = await s.linked(at);
    if (name.value === at) {
      linked.value = { ...l, project: at };
    }
  } catch {}
}
// Read as a project opens, and again as the server tells a change: one an agent linked with treefy link shows
effect(() => {
  void name.value;
  void changes.value;
  void loadLinked();
});

/** The project open's tree docs, the links it reads them by, and the names it goes by (its own and its top folder's), once read. */
const known = () => {
  const l = linked.value;
  const p = project.value;
  return l && p && l.project === name.value
    ? {
        docs: p.catalog.flows.map((f) => f.path),
        l,
        self: [
          l.project,
          ...(p.root ? [p.root.slice(p.root.lastIndexOf("/") + 1)] : []),
        ],
      }
    : undefined;
};

/** The repos the project open's tree docs link into that aren't linked to it, across its flows, each with its links; dismissed ones too. */
export const unlinked = computed(() => {
  const k = known();
  return k ? toLink(project.value!.catalog.flows, k.l, k.self) : [];
});
/** The ones that ask to be linked, those not dismissed: their number is the badge on Settings and its Project tab, and the Overview's notice. */
export const needLink = computed(() => {
  const gone = linked.value?.dismissed ?? [];
  return unlinked.value.filter((r) => !gone.includes(r.repo));
});

// The repos the docs link into that ask to be linked, each linked with no press when it sits beside the project on the branch of the
// review open (apps/local/shared/links.ts#autoLink): asked once a project, entry and names
let tried = "";
effect(() => {
  const s = src.value;
  const entry = route.value.entry;
  const repos = needLink.value.map((r) => r.repo);
  const at = name.value;
  const key = `${at}|${entry}|${repos.join(",")}`;
  if (!(s?.autoLink && entry && repos.length) || key === tried) {
    return;
  }
  tried = key;
  void s
    .autoLink(at, repos, entry)
    .then((done) => {
      if (done.length && name.value === at) {
        toast(`Linked ${done.join(", ")}: on this branch beside the project`);
        // Its links resolve now: the review on screen is read again, as a change on disk would have it
        changed(at);
      }
    })
    .catch(() => {});
});

/** The repo a path's first folder names when it isn't linked to the project, as a tour's step names a doc or a file in another repo. */
export const unlinkedOf = (path: string) => {
  const k = known();
  const to = k && whereTo(path, k.docs, k.l, k.self);
  return to?.kind === "unlinked" ? to.repo : undefined;
};

/** Why what a path names can't open, when it's in a repo not linked: a line that says so, and a press to link it in Settings. */
export function LinkAsk({ path }: { path: string }) {
  const repo = unlinkedOf(path);
  return repo ? (
    <span class="lk-ask">
      {repo} isn't linked to this project, so it can't open here.
      <button
        type="button"
        class="lk-ov"
        onClick={() => goLink(repo)}
        title="Settings › Project › Linked repos"
      >
        <Link size={14} />
        Link {repo}
        <ChevronRight size={13} />
      </button>
    </span>
  ) : null;
}

/**
 * What a code reference names that can't be read, as a page that isn't there says it: the file in a repo not linked to the project,
 * with a press to link it in Settings; one in a linked repo that has no such file there or on this branch; else not in this change.
 */
export function NotHere({ path }: { path: string }) {
  const k = known();
  const to = k && whereTo(path, k.docs, k.l, k.self);
  const [title, why] =
    to?.kind === "unlinked"
      ? [
          `In ${to.repo}, another repo`,
          `This code lives in ${to.repo}, which isn't linked to this project, so it can't be read here. Link it once in Settings, and its files and docs open from here.`,
        ]
      : to?.kind === "linked"
        ? [
            `Not in ${to.repo}`,
            `${to.repo} is linked, but neither its folder nor a worktree of it on this branch has this file. Check the branch out there, or link the folder that has it.`,
          ]
        : [
            "Not in this change",
            "Neither this change nor the working tree has this file: it may be renamed, or not written yet.",
          ];
  const repo = to && to.kind !== "here" ? to.repo : undefined;
  return (
    <div class="nothere">
      <span class="nh-code" aria-hidden="true">
        404
      </span>
      <strong>{title}</strong>
      <p>{why}</p>
      {repo && (
        <button
          type="button"
          class="lk-ov"
          onClick={() => goLink(repo)}
          title="Settings › Project › Linked repos"
        >
          <Link size={14} />
          {to?.kind === "unlinked" ? `Link ${repo}` : "Linked repos"}
          <ChevronRight size={13} />
        </button>
      )}
    </div>
  );
}

/**
 * Opens a linked repo's tree doc over the page, where its link was pressed: the repo connected first when it isn't yet. From a branch's
 * review, as that branch has it there, or its worktree on it (`entryFor`).
 */
async function openLinked(
  to: Extract<Where, { kind: "linked" }>,
  el: HTMLElement
) {
  const s = src.value;
  const from = project.value?.entries.find(
    (e) => e.id === route.value.entry
  )?.target;
  const branch = from?.kind === "branch" ? from.name : undefined;
  try {
    const { name: n } = await s.connect!(to.path);
    names.value = await s.projects();
    const docOf = (p: Project) =>
      resolveLink(
        p.catalog.flows.map((f) => f.path),
        to.rest
      );
    // Answered from what was read of it last: a doc written since is in what's read behind that, told only where it differs
    let newer: Project | undefined;
    let p = await s.project(n, (now) => (newer = now));
    for (let i = 0; i < 20 && !docOf(p) && !newer; i++) {
      await new Promise((done) => setTimeout(done, 100));
    }
    p = newer ?? p;
    const { catalog, entries } = p;
    const doc = docOf(p);
    if (doc) {
      linkedDocs.set(n, catalog);
      const entry = entryFor(entries, branch)?.id ?? "";
      peek(
        { doc, node: el.dataset.node, at: { repo: n, entry, side: "head" } },
        el
      );
    } else {
      toast(`No tree doc ${to.rest} in ${to.repo}`);
    }
  } catch (e) {
    toast(
      `${to.repo} didn't open: ${e instanceof Error ? e.message : String(e)}`
    );
  }
}

/** The page of what a card showed of a linked repo: that repo opened, then its page. */
export async function goLinked(repo: string, to: Route) {
  go({ view: to.view });
  await open(repo);
  if (name.value === repo) {
    go(to);
  }
}

// A press on a wikilink into a linked repo opens it right there, wherever the link is drawn (Spans and the prose mark each with
// data-doc): caught on its way down, before the view's own handler, which looks only among this project's docs by the link's
// whole path. So is one to the project itself by its own name. A link in a linked repo's doc is that repo's, the card's to open.
// One into a repo not linked says why it can't open, and Settings opens at it, to link it
if (typeof document !== "undefined" && "addEventListener" in document) {
  document.addEventListener(
    "click",
    (e) => {
      const el = (e.target as Element | null)?.closest?.<HTMLElement>(
        ":is(.s-wiki, .hereref)[data-doc]"
      );
      const k = el && !el.closest(".pk[data-repo]") ? known() : undefined;
      const link = el?.dataset.doc ?? "";
      const to = k && whereTo(link, k.docs, k.l, k.self);
      if (!el) {
        return;
      }
      if (to?.kind === "linked" && src.value.connect) {
        e.stopPropagation();
        e.preventDefault();
        void openLinked(to, el);
      } else if (k && to?.kind === "here" && !resolveLink(k.docs, link)) {
        e.stopPropagation();
        e.preventDefault();
        openDoc(
          { doc: to.doc, node: el.dataset.node },
          { entry: route.value.entry }
        );
      } else if (to?.kind === "unlinked" && src.value.link) {
        e.stopPropagation();
        e.preventDefault();
        toast(
          `${to.repo} isn't linked to this project, so its docs can't open`
        );
        goLink(to.repo);
      }
    },
    true
  );
}
