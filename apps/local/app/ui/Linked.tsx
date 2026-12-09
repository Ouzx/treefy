import { effect, signal } from "@preact/signals";
import { resolveLink } from "@treefy/core";
import type { Tree } from "@treefy/core";
import { useMemo } from "preact/hooks";

import { entryFor, unlinkedIn, whereTo } from "../lib/linked";
import type { Where } from "../lib/linked";
import {
  changes,
  go,
  name,
  names,
  open,
  patch,
  project,
  route,
  settingsOpen,
  src,
  toast,
} from "../store";
import type { Linked } from "../types";
import { Info } from "./icons";

// The repos linked to the project open (apps/local/links.ts): a wikilink whose first folder is one's name opens that repo's doc,
// and the links into a repo not linked say how to link it. One whose first folder is the project's own name opens its doc here.
// A snapshot has no server, so its links stay as they are

/** The repos linked to the project open, and the folders at its top, as the server read them last; none in a snapshot. */
export const linked = signal<(Linked & { project: string }) | undefined>(
  undefined
);
/** The repo a note asked Settings to link, by its name: Settings opens at Linked repos with the name filled in. */
export const askLink = signal<string | undefined>(undefined);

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

/**
 * Opens a linked repo's tree doc: the repo connected first when it isn't yet, then opened at the doc the rest of the link names. From
 * a branch's review, in that repo's review of the branch, or of its worktree on it (`entryFor`), when it has one.
 */
async function openLinked(to: Extract<Where, { kind: "linked" }>) {
  const s = src.value;
  const from = project.value?.entries.find(
    (e) => e.id === route.value.entry
  )?.target;
  const branch = from?.kind === "branch" ? from.name : undefined;
  try {
    const { name: n } = await s.connect!(to.path);
    names.value = await s.projects();
    if (n !== name.value) {
      go({ view: "docs" });
      await open(n);
    }
    const p = name.value === n ? project.value : undefined;
    const doc =
      p &&
      resolveLink(
        p.catalog.flows.map((f) => f.path),
        to.rest
      );
    if (p && doc) {
      const e = entryFor(p.entries, branch);
      go(e ? { view: "review", entry: e.id, doc } : { view: "docs", doc });
    } else {
      toast(`No tree doc ${to.rest} in ${to.repo}`);
    }
  } catch (e) {
    toast(
      `${to.repo} didn't open: ${e instanceof Error ? e.message : String(e)}`
    );
  }
}

// A press on a wikilink into a linked repo opens it there, wherever the link is drawn (Spans and the prose mark each with
// data-doc): caught on its way down, before the view's own handler, which looks only among this project's docs by the link's
// whole path. So is one to the project itself by its own name, opened here as the view opens a doc: in the review, its flow
if (typeof document !== "undefined" && "addEventListener" in document) {
  document.addEventListener(
    "click",
    (e) => {
      const el = (e.target as Element | null)?.closest?.<HTMLElement>(
        ".s-wiki[data-doc]"
      );
      const k = el && known();
      const link = el?.dataset.doc ?? "";
      const to = k && whereTo(link, k.docs, k.l, k.self);
      if (to?.kind === "linked" && src.value.connect) {
        e.stopPropagation();
        e.preventDefault();
        void openLinked(to);
      } else if (k && to?.kind === "here" && !resolveLink(k.docs, link)) {
        e.stopPropagation();
        e.preventDefault();
        if (route.value.view === "review") {
          patch({
            doc: to.doc,
            node: undefined,
            file: undefined,
            hunk: undefined,
          });
        } else {
          go({ view: "docs", doc: to.doc });
        }
      }
    },
    true
  );
}

/** A note for each repo a tree's links lead into that isn't linked to the project, once a repo: why they can't open, and how to link it. */
export function LinkNotes({ tree }: { tree: Tree }) {
  const [l, p] = [linked.value, project.value];
  const repos = useMemo(() => {
    const k = known();
    return k ? unlinkedIn(tree, k.docs, k.l, k.self) : [];
  }, [tree, l, p]);
  return (
    <>
      {repos.map((r) => (
        <p key={r} class="xrepo" role="note">
          <Info />
          <span>
            <code>{r}</code> isn't linked to this project, so links into it
            can't open. Link it in{" "}
            <button
              type="button"
              class="xrepo-go"
              onClick={() => {
                askLink.value = r;
                settingsOpen.value = true;
              }}
            >
              Settings → Linked repos
            </button>
            , or have your agent run <code>treefy link {r} &lt;path&gt;</code>.
          </span>
        </p>
      ))}
    </>
  );
}
