import { lineOf, taskOf } from "@treefy/core";
import type { ComponentChildren } from "preact";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";

import { Avatar, EntryIcon } from "../../shared/bits";
import {
  cycle,
  historyOf,
  kindIn,
  outlineOf,
  placesOf,
  read,
  remember,
  SCOPE_KIND,
  SCOPES,
  wordsIn,
} from "../../shared/box";
import type { Found, Recent, Scope } from "../../shared/box";
import { Kind } from "../../shared/Crumbs";
import {
  Book,
  Branch,
  Code,
  Columns,
  Command,
  Commit as CommitIcon,
  Diff,
  External,
  FileIcon,
  Fit,
  Gear,
  History,
  Info,
  Message,
  Monitor,
  Orbit,
  PathIcon,
  PullRequest,
  Pulse,
  Question,
  Search,
  Swatches,
  Tree,
  Volume,
  Wand,
  Refresh,
} from "../../shared/icons";
import { byRank } from "../../shared/inbox";
import type { Action } from "../../shared/keys";
import { useLayer } from "../../shared/Modal";
import { codeOf } from "../../shared/named";
import { PrMark } from "../../shared/PrMark";
import {
  allPrs,
  changesOf,
  filesOf,
  graphs,
  prsHere,
  refOf,
  refsOf,
  remotes,
  repoName,
  reposOf,
  titleOf,
} from "../../shared/prs";
import { tasksHere } from "../../shared/tasks";
import { Keys } from "../../shared/Tip";
import { model } from "../../shared/tree";
import { useSearched } from "../../shared/used";
import { ago, fuzzy, store as kept, plural } from "../../shared/util";
import { openInEditor, openOnGitHub } from "../../shared/where";
import {
  boxQuery,
  COLORS,
  cycleColors,
  cycleTheme,
  go,
  helpOpen,
  here,
  home,
  name,
  names,
  open as openProject,
  paletteOpen,
  patch,
  project,
  readFile,
  reviews,
  route,
  settingsOpen,
  src,
  writeNote,
} from "../../store";
import type { Route, Tab } from "../../store";
import type { Commit, Def, Entry, Pr } from "../../types";
import { blameOn, filterFiles } from "../files/Files";
import { searchCode } from "../files/Search";
import { findable, findOpen } from "../find/FindBar";
import { openLegend } from "../help/Legend";
import { canTour, openTours, startTour } from "../help/Tour";
import { readPrs, sync } from "../prs/Prs";
import { openPr } from "../review/Review";
import { flipMute, prsRead, viewTo } from "../shell/Shell";
import { zen } from "../shell/zen";

interface Item extends Found {
  group: string;
  /** A command's keys. */
  /** The action whose key does it too, drawn beside it, so the box teaches the keys. */
  keys?: Action;
  icon: ComponentChildren;
  /** Where a place goes: kept among the recents. */
  route?: Route;
  /** What a command does. */
  run?: () => void;
  /** The file a place opens. */
  path?: string;
  /** A page on GitHub it opens, in a new tab. */
  href?: string;
  /** What it is, which prs:, branches:, commits: and projects: search. */
  kind?: "pr" | "branch" | "commit" | "project";
  /** A recent one, as it was kept. */
  kept?: Recent;
}

const VIEWS: [Tab, string, ComponentChildren][] = [
  ["overview", "Overview", <Pulse />],
  ["review", "Review", <Columns />],
  ["wizard", "Wizard", <Wand />],
  ["diff", "Diff", <Diff />],
  ["prs", "PRs", <Branch />],
  ["files", "Files", <Code />],
  ["docs", "Docs", <Orbit />],
];

/** What a change, or a PR with none here, is found by besides its name: its PRs' words, labels and files, its repos, its last commit's words, and what its agent says it does. */
function foundBy(prs: readonly Pr[], e?: Entry): NonNullable<Item["also"]> {
  const said = tasksHere();
  const branch =
    e?.target.kind === "branch" ? e.target.name : e?.branch || prs[0]?.head;
  const task = branch && taskOf(said.links, branch);
  return [
    ...prs.flatMap((p) => [
      ["PR", refOf(p, true)] as const,
      ["title", p.title] as const,
      ["branch", p.head] as const,
      ["into", p.base] as const,
      ["repo", p.repo ? repoName(p.repo) : ""] as const,
      ["author", p.author ?? ""] as const,
      ["state", p.state] as const,
      ["label", p.labels?.join(", ") ?? ""] as const,
    ]),
    ...(e
      ? [
          ...reposOf(e).map((r) => ["repo", r] as const),
          ["branch", e.label] as const,
          ["subject", e.subject ?? ""] as const,
          ["author", e.author ?? ""] as const,
        ]
      : []),
    ...(branch && task
      ? [
          ["does", lineOf(said, branch)?.says ?? ""] as const,
          ["task", task === branch ? "" : task] as const,
        ]
      : []),
    ...prs.map((p) => ["file", filesOf(p).join("\n")] as const),
  ];
}

/** A branch or worktree by its own name, one with a PR too, which says it: what branches: lists. */
const branchItem = ({
  entry: e,
  prs,
}: ReturnType<typeof changesOf>[number]): Item => ({
  group: "Branches",
  label: e.label,
  hint: prs.length
    ? `${refsOf(prs, " · ")} ${prs[0]!.title}`
    : titleOf(e, [], reposOf(e)).sub,
  also: foundBy(prs, e),
  kind: "branch",
  icon: <EntryIcon entry={e} />,
  route: { view: "review", entry: e.id },
});

/** A PR with no change to review, merged, closed or a fork's: its card on the PRs page. */
const awayItem = (p: Pr): Item => ({
  group: "PRs whose branch isn't here",
  label: `#${p.number} ${p.title}`,
  hint: [p.state, p.repo && repoName(p.repo), `${p.head} → ${p.base}`]
    .filter(Boolean)
    .join(" · "),
  also: foundBy([p]),
  icon: <PrMark prs={[p]} size={16} />,
  route: { view: "prs", pr: p.id },
});

/** The PR `front#173` names where the list hasn't it, as one older than the newest hundred: on GitHub, by its repo's other PRs' address. */
function lostItem(text: string): Item | undefined {
  const [, repo, n] = /^(.+?)\s*#(\d+)$/.exec(text) ?? [];
  if (!repo) {
    return undefined;
  }
  const named = graphs.value.flatMap((g) => {
    const by = fuzzy(repo, repoName(g.repo));
    const url = g.prs.find((p) => p.url)?.url;
    return by && url ? [{ g, url, score: by.score }] : [];
  });
  // Listed already, in any repo of those letters; or newer than any there is
  const has = (x: (typeof named)[number]) =>
    x.g.prs.some((p) => p.number === Number(n));
  const [at] = named
    .filter((x) => x.g.prs.some((p) => (p.number ?? 0) > Number(n)))
    .sort((a, b) => b.score - a.score);
  return !at || named.some(has)
    ? undefined
    : {
        group: "On GitHub",
        label: `${repoName(at.g.repo)} #${n}`,
        hint: "an older one, opens on GitHub",
        icon: <PullRequest />,
        href: at.url.replace(/\d+$/, n!),
      };
}

/** What each scope's query asks for, said in the box while it's empty. */
const ASK: Record<Scope, string> = {
  all: "Search changes, flows, nodes, files…",
  commands: "Run a command…",
  file: "Go to a symbol in this file…",
  symbols: "Go to a symbol, by its name…",
  line: "Go to a line in this file…",
  history: "contents:word  path:src/  message:word…",
  pr: "A PR by its number…",
  prs: "A PR by its number, repo#number, title, branch, author, label or file…",
  branches: "A branch or a worktree, by its name, repo or last commit…",
  commits: "A commit, by its subject or author…",
  projects: "A project to switch to, by its name…",
  help: "The prefixes, each its own search…",
};

/** The file open where the box was opened (Files, or a change picked in a review), and the side of a review it's read on. */
function openFile(
  r: Route
): { path: string; at?: { entry: string; side: "base" | "head" } } | undefined {
  if ((r.view !== "files" && r.view !== "review") || !r.file) {
    return undefined;
  }
  const changed =
    r.entry && reviews.value.get(r.entry)?.files.some((f) => f.path === r.file);
  if (r.view === "review") {
    return {
      path: r.file,
      at: r.entry && changed ? { entry: r.entry, side: "head" } : undefined,
    };
  }
  return {
    path: r.file,
    at:
      r.entry && r.side && changed
        ? { entry: r.entry, side: r.side }
        : undefined,
  };
}

/**
 * ⌘K, one box for every place and command: it opens on your recent ones; `>` runs a command, each with its key, `@` goes to a symbol
 * of the open file, `#` to a symbol anywhere, `:` to a line, a number to a PR, and `?` lists the prefixes. Tab cycles the scope.
 */
export function Palette() {
  // Opened by a key that asks for a scope (` twice: prs:), at it; else empty
  const [q, setQ] = useState(() => {
    const at = boxQuery.value;
    boxQuery.value = "";
    return at;
  });
  // A third ` once it's open turns it to projects: (modules/shell/Shell.tsx#Shell), counted on the key
  const turned = boxQuery.value;
  useEffect(() => {
    if (turned) {
      boxQuery.value = "";
      setQ(turned);
    }
  }, [turned]);
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const p = project.value;
  const r = route.value;
  const reviewsNow = reviews.value;
  const { scope, text } = read(q);
  const recentKey = `treefy:recent:${name.value}`;
  const [recents, setRecents] = useState<Recent[]>(() =>
    kept.get(recentKey, [])
  );
  const close = () => (paletteOpen.value = false);
  const box = useRef<HTMLDivElement>(null);
  useLayer(true, close, box);
  const open = useMemo(() => openFile(r), [r, reviewsNow]);

  // The changes as the picker lists them, the branches only origin has among them
  const changes = useMemo(
    () => changesOf(p?.entries ?? [], prsHere(), remotes.value),
    [p, prsHere(), remotes.value]
  );
  // Everything a word can find: the views, the changes, the flows and their nodes, the files they name, the commands
  const items = useMemo<Item[]>(() => {
    if (!p) {
      return [];
    }
    const out: Item[] = [];
    for (const [view, label, icon] of VIEWS) {
      out.push({
        group: "Go to",
        label,
        icon,
        keys: view,
        route: viewTo(view),
      });
    }
    // The projects connected, to switch to, as the switcher at the top does
    for (const n of names.value) {
      out.push({
        group: "Projects",
        label: n,
        hint: n === name.value ? "open now" : "a project",
        kind: "project",
        icon: <Avatar name={n} />,
        run: () => {
          if (n !== name.value) {
            go(home());
            void openProject(n);
          }
        },
      });
    }
    // The changes in the picker's order: the PRs first, by number and title, then the branches and worktrees, then the commits
    for (const { entry: e, prs } of changes) {
      const t = titleOf(e, prs, reposOf(e));
      const pr = prs.length > 0;
      out.push({
        group: "Changes",
        label: t.title,
        hint: t.sub,
        also: foundBy(prs, e),
        kind: pr ? "pr" : e.target.kind === "commit" ? "commit" : "branch",
        icon: pr ? <PrMark prs={prs} size={16} /> : <EntryIcon entry={e} />,
        route: { view: "review", entry: e.id },
      });
    }
    const seen = new Set<string>();
    const file = (
      path: string,
      hint?: string,
      route: Route = { view: "files", file: path }
    ) => {
      if (seen.has(path)) {
        return;
      }
      seen.add(path);
      out.push({
        group: "Files",
        label: path,
        hint,
        icon: <PathIcon path={path} />,
        route,
        path,
      });
    };
    for (const f of p.catalog.flows) {
      out.push({
        group: "Flows",
        label: f.title,
        hint: f.path,
        icon: <Book />,
        route: { view: "docs", doc: f.path },
      });
      const m = model(f.tree);
      for (const [id, n] of m.byId) {
        const nm = m.names.get(id);
        if (nm) {
          out.push({
            group: "Nodes",
            label: nm,
            hint: f.title,
            icon: <Tree />,
            route: { view: "docs", doc: f.path, node: id },
          });
        }
        for (const pl of codeOf(f.path, n)) {
          file(pl.path);
        }
      }
    }
    const cur = r.entry && reviewsNow.get(r.entry);
    if (cur) {
      for (const f of cur.files) {
        file(f.path, "changed", {
          view: "files",
          file: f.path,
          entry: r.entry,
          side: "head",
        });
      }
    }
    const act = (
      label: string,
      icon: ComponentChildren,
      run: () => void,
      keys?: Action
    ) => out.push({ group: "Commands", label, icon, keys, run });
    act(
      "Switch theme: system, light or dark",
      <Monitor />,
      cycleTheme,
      "theme"
    );
    const palettes = COLORS.map((c) => c.name);
    act(
      `Switch color theme: ${palettes.slice(0, -1).join(", ")} or ${palettes.at(-1)}`,
      <Swatches />,
      cycleColors
    );
    act("Mute the chime, or let it ring", <Volume />, flipMute, "mute");
    if (src.value.sync) {
      act(
        "Refresh: fetch every repo, and read the PRs again",
        <Refresh />,
        () => void sync(name.value, "asked"),
        "refresh"
      );
    }
    act(
      "Zen mode: fold the top bar and the tabs away, or bring them back",
      <Fit />,
      () => (zen.value = !zen.value),
      "zen"
    );
    act("Filter the files", <Code />, filterFiles, "filter");
    act("Settings", <Gear />, () => (settingsOpen.value = true), "settings");
    act(
      "Talk to your agent: the review session",
      <Message />,
      () => writeNote(),
      "session"
    );
    act(
      "Legend: what the marks and colors mean, page by page",
      <Info />,
      openLegend,
      "legend"
    );
    act(
      "Keyboard shortcuts",
      <Question />,
      () => (helpOpen.value = true),
      "help"
    );
    act(
      "Draw a tree: paste one to read it on a page of its own",
      <Tree />,
      () => go({ view: "draw" })
    );
    if (canTour()) {
      act("Take the tour of the app", <Book />, () => void startTour());
      act(
        "Take the tour of the keys: move, scroll, act",
        <Book />,
        () => void startTour(0, 1)
      );
      act("Tours: every step of the tours", <Book />, () => openTours());
    }
    if (!src.value.snapshot) {
      act(
        "Open in VS Code, at the line you are on",
        <External />,
        () => void openInEditor(),
        "editor"
      );
    }
    if (p.github) {
      act("Open on GitHub", <External />, () => void openOnGitHub());
    }
    // Review, the Wizard and Diff find in the page with the code search's key; elsewhere the key searches the code (modules/find/FindBar.tsx#findKey)
    const findHere = findable();
    if (findHere) {
      act(
        r.view === "wizard"
          ? "Find in the steps"
          : "Find in this review: its flows and code",
        <Search />,
        () => (findOpen.value = true),
        "searchCode"
      );
    }
    if (src.value.grep) {
      act(
        "Search the code: words, /regex/, path:, symbol:",
        <Search />,
        searchCode,
        findHere ? undefined : "searchCode"
      );
    }
    if (r.view === "files" && src.value.blame) {
      act(
        "Blame: who last changed each line",
        <History />,
        () => (blameOn.value = !blameOn.value),
        "blame"
      );
    }
    if (r.view === "review") {
      // Review's tabs, by their names, as Q and E switch them; its PR on GitHub, as Shift and G opens it (ADR-116)
      act("Flows: the flows beside the code", <Command />, () =>
        patch({ mode: "split" })
      );
      act(
        "Map: the coverage map, each flow against the files",
        <Command />,
        () => patch({ mode: "map" })
      );
      act("Flags: the flags and the PR body", <Command />, () =>
        patch({ mode: "flags" })
      );
      act("PR: its own description, then treefy's part", <PullRequest />, () =>
        patch({ mode: "pr" })
      );
      const prs = prsHere().get(r.entry ?? "") ?? [];
      for (const [i, pr] of prs.entries()) {
        act(
          prs.length > 1
            ? `Open its PR on GitHub: ${refOf(pr, true)}`
            : "Open its PR on GitHub",
          <PullRequest />,
          () => openPr(pr.url),
          i ? undefined : "github"
        );
      }
      act(
        "Read first: the next call, doubt or must-read change",
        <Command />,
        () => here.first?.(),
        "readFirst"
      );
    }
    return out;
  }, [p, reviewsNow, r.entry, r.view, changes, tasksHere()]);
  const branches = useMemo(
    () =>
      changes.filter((c) => c.entry.target.kind !== "commit").map(branchItem),
    [changes, tasksHere()]
  );

  // The PRs with no change to review, the open ones first, then the newest
  const away = useMemo(() => {
    const listed = new Set(changes.flatMap((c) => c.prs));
    return allPrs.value
      .filter((x) => x.number && !listed.has(x))
      .sort(byRank)
      .map(awayItem);
  }, [changes, allPrs.value]);

  // The symbols tree docs name, for #
  const named = useMemo<Item[]>(() => {
    const out = new Map<string, Item>();
    for (const f of p?.catalog.flows ?? []) {
      for (const n of model(f.tree).byId.values()) {
        for (const pl of codeOf(f.path, n)) {
          if (pl.symbol) {
            out.set(`${pl.path}#${pl.symbol}`, {
              group: "Symbols tree docs name",
              label: pl.symbol,
              hint: pl.path,
              icon: <Code />,
              route: { view: "files", file: pl.path, symbol: pl.symbol },
              path: pl.path,
            });
          }
        }
      }
    }
    return [...out.values()];
  }, [p]);

  // The open file's outline, for @; read when asked
  const [outline, setOutline] = useState<Item[] | undefined>();
  useEffect(() => {
    if (scope !== "file" || !open || outline) {
      return;
    }
    let live = true;
    void readFile(open.path, open.at).then((t) => {
      if (!live) {
        return;
      }
      const to = (s: { path: string; line: number }): Route => ({
        view: "files",
        file: open.path,
        symbol: s.path,
        line: undefined,
        entry: open.at?.entry,
        side: open.at?.side,
      });
      setOutline(
        (t ? outlineOf(open.path, t) : []).map((s) => ({
          group: open.path,
          label: s.path,
          hint: `line ${s.line}`,
          icon: <Kind kind={s.kind} />,
          route: to(s),
          path: open.path,
        }))
      );
    });
    return () => {
      live = false;
    };
  }, [scope, open?.path]);

  // Where a whole name is defined, for #, asked of the server a moment after the typing stops
  const [defs, setDefs] = useState<{ word: string; defs: Def[] }>();
  useEffect(() => {
    if (
      scope !== "symbols" ||
      !/^[A-Za-z_$][\w$]+$/.test(text) ||
      !src.value.definitions ||
      defs?.word === text
    ) {
      return;
    }
    const word = text;
    const t = setTimeout(
      () =>
        void src.value.definitions!(name.value, word).then(
          (d) => setDefs({ word, defs: d.defs }),
          () => setDefs({ word, defs: [] })
        ),
      220
    );
    return () => clearTimeout(t);
  }, [scope, text]);

  // The PRs, which every search finds among: read if nothing has yet
  useEffect(() => {
    if (!prsRead()) {
      readPrs().catch(() => {});
    }
  }, []);

  // History search: the commits whose lines or message held it, asked a moment after the typing stops
  const [found, setFound] = useState<
    { q: string; commits: Commit[]; cut: boolean } | { q: string; why: string }
  >();
  useEffect(() => {
    const h = historyOf(q);
    if (scope !== "history" || (!h.contents && !h.message)) {
      return;
    }
    const ask = src.value.commits;
    if (!ask) {
      return setFound({
        q,
        why: "History search needs the local server: treefy app.",
      });
    }
    const t = setTimeout(
      () =>
        void ask(name.value, h).then(
          (c) => setFound({ q, ...c }),
          (e: unknown) =>
            setFound({ q, why: e instanceof Error ? e.message : String(e) })
        ),
      300
    );
    return () => clearTimeout(t);
  }, [scope, q]);

  // Each row: its item, the places in its label to mark, and what its hint says in place of its own, when that's what found it; `near`,
  // one the search didn't find: its letters alone, a branch for a PR, another search
  const shown = useMemo((): {
    i: Item;
    hits: number[];
    hint?: string;
    near?: boolean;
  }[] => {
    // Every word of it, in the label or in what else it's found by
    const byWords = (pool: Item[]) =>
      pool.flatMap((i) => {
        const m = wordsIn(text, i);
        return m
          ? [
              {
                i,
                hint: m.hint,
                hits: placesOf(text, i.label),
                score: m.score,
              },
            ]
          : [];
      });
    // Else its letters, in order in the label
    const byLetters = (pool: Item[]) =>
      pool.flatMap((i) => {
        const m = !wordsIn(text, i) && fuzzy(text, i.label);
        return m ? [{ i, hint: i.hint, near: true, ...m }] : [];
      });
    const best = (
      list: (ReturnType<typeof byWords>[number] & { near?: boolean })[],
      max: number
    ) =>
      list
        .sort((a, b) => b.score - a.score)
        .slice(0, max)
        .map(({ score: _, ...row }) => row);
    const match = (pool: Item[], max = 60) =>
      best([...byWords(pool), ...byLetters(pool)], max);
    const plain = (pool: Item[]) =>
      pool.map((i) => ({ i, hits: [] as number[] }));
    const near = (pool: Item[]) =>
      plain(pool).map((x) => ({ ...x, near: true }));
    if (scope === "help") {
      return near([
        ...SCOPES.filter((s) => s.prefix).map((s): Item => ({
          group: "Prefixes",
          label: `${s.prefix}  ${s.label}`,
          hint:
            s.scope === "file"
              ? "symbols of the file open"
              : s.scope === "symbols"
                ? "symbols in the whole repo"
                : s.scope === "line"
                  ? "a line of the file open"
                  : s.scope === "history"
                    ? "with path: and message:, commits by what they changed"
                    : s.scope === "prs"
                      ? "PRs by number, title, branch, repo, author, state, label or file; pr: too"
                      : s.scope === "branches"
                        ? "branches and worktrees by name, repo or last commit"
                        : s.scope === "commits"
                          ? "commits by subject or author; commit: too"
                          : s.scope === "projects"
                            ? "the projects connected, to switch to; repos: too"
                            : "each with its key",
          icon: <Search />,
          run: () => setQ(s.prefix),
        })),
        {
          group: "Prefixes",
          label: "123  A PR",
          hint: "its number; with a few letters of its repo first, that repo's: app#123",
          icon: <Branch />,
          run: () => setQ(""),
        },
      ]);
    }
    if (scope === "commands") {
      return match(
        items.filter((i) => i.group === "Commands"),
        100
      );
    }
    if (scope === "file") {
      return outline ? match(outline, 200) : [];
    }
    if (scope === "symbols") {
      const exact =
        defs?.word === text
          ? defs.defs.map((d): Item => ({
              group: "Defined in the code, by name",
              label: text,
              hint: `${d.path}:${d.lines[0]}`,
              icon: <Code />,
              route: {
                view: "files",
                file: d.path,
                symbol: text,
                line: undefined,
              },
              path: d.path,
            }))
          : [];
      return [...match(named), ...plain(exact)];
    }
    if (scope === "line") {
      const n = Number(text);
      return open && Number.isInteger(n) && n > 0
        ? plain([
            {
              group: "Line",
              label: `Line ${n}`,
              hint: open.path,
              icon: <FileIcon />,
              route: {
                view: "files",
                file: open.path,
                line: n,
                symbol: undefined,
                entry: open.at?.entry,
                side: open.at?.side,
              },
              path: open.path,
            },
          ])
        : [];
    }
    if (scope === "history") {
      return found?.q === q && "commits" in found
        ? plain(
            found.commits.map((c): Item => ({
              group: "Commits",
              label: c.subject,
              hint: `${c.short} · ${c.author} · ${ago(c.date)}`,
              icon: <CommitIcon />,
              route: { view: "review", entry: `commit:${c.rev}` },
            }))
          )
        : [];
    }
    // A kind by name, every one of them when nothing follows
    const kind = SCOPE_KIND[scope];
    if (kind) {
      const pool =
        kind === "branch" ? branches : items.filter((i) => i.kind === kind);
      // The PRs with no change to review after those with one, the open ones first
      const rest = kind === "pr" ? away : [];
      if (!text) {
        return plain([...pool, ...rest].slice(0, 200));
      }
      const words = [
        ...best(byWords(pool), 200),
        ...best(byWords(rest), 200),
      ].slice(0, 200);
      const lost = kind === "pr" ? lostItem(text) : undefined;
      if (words.length || lost) {
        return [...words, ...near(lost ? [lost] : [])];
      }
      // No PR of these words, but a branch: said so in one row, which opens it
      const [none] =
        kind === "pr"
          ? best(byWords(items.filter((i) => i.kind === "branch")), 1)
          : [];
      return none
        ? [
            {
              ...none,
              near: true,
              i: { ...none.i, group: "No PR matches, but a branch does" },
            },
          ]
        : best(byLetters([...pool, ...rest]), 200);
    }
    if (scope === "pr") {
      const list = allPrs.value
        .filter((x) => x.number && String(x.number).startsWith(text))
        .sort((a, b) => a.number! - b.number!);
      return list.length
        ? plain(
            list
              .slice(0, 40)
              .map((x): Item => ({ ...awayItem(x), group: "PRs" }))
          )
        : near([
            {
              group: "PRs",
              label: `#${text}${prsRead() ? " is not in the list" : ""}`,
              icon: <PullRequest />,
              route: { view: "prs", pr: `pr:${text}` },
            },
          ]);
    }
    if (text) {
      // A kind's word alone, as pr, commits or repos: that kind first, then what else it finds
      const k = kindIn(text);
      const lead =
        k === "branch" ? branches : k ? items.filter((i) => i.kind === k) : [];
      const lost = lostItem(text);
      return [
        ...plain(lead.slice(0, 40)),
        ...match([...items, ...away, ...named]).filter(
          (x) => !lead.includes(x.i)
        ),
        ...near(lost ? [lost] : []),
      ];
    }
    // Nothing typed: your recent places and commands, then where to go and what to run, then the changes and flows
    const back = recents.flatMap((x): Item[] =>
      x.route
        ? [
            {
              ...x,
              group: "Recent",
              icon: x.path ? <PathIcon path={x.path} /> : <History />,
              kept: x,
            },
          ]
        : items
            .filter((i) => i.group === "Commands" && i.label === x.label)
            .map((i) => ({ ...i, group: "Recent", kept: x }))
    );
    return plain([
      ...back,
      ...["Go to", "Commands", "Changes", "Flows"].flatMap((g) =>
        items.filter((i) => i.group === g)
      ),
    ]);
  }, [
    scope,
    q,
    text,
    items,
    branches,
    away,
    named,
    outline,
    defs,
    recents,
    open,
    found,
  ]);

  const picked = useSearched(scope, {
    chars: text.length,
    found: shown.filter((x) => !x.near).length,
  });
  const pick = (i: Item, n: number) => {
    if (i.group === "Prefixes") {
      return i.run?.();
    }
    picked(n);
    if (i.href) {
      close();
      return void window.open(i.href, "_blank", "noopener");
    }
    // A project is no place in this one, nor a command: the box lists them all, and switching to one moves none of its recents out
    if (i.kind !== "project") {
      const next = remember(
        recents,
        i.kept ??
          (i.route
            ? {
                group: i.group,
                label: i.label,
                hint: i.hint,
                route: i.route,
                path: i.path,
              }
            : { group: "Commands", label: i.label })
      );
      setRecents(next);
      kept.set(recentKey, next);
    }
    close();
    if (i.route) {
      go(i.route);
    } else {
      i.run?.();
    }
  };

  // Focused as it opens, the caret after what it opened with
  useEffect(() => {
    const i = input.current;
    i?.focus();
    i?.setSelectionRange(i.value.length, i.value.length);
  }, []);
  useEffect(() => setAt(0), [q]);
  useEffect(
    () =>
      list.current
        ?.querySelector(".pi.on")
        ?.scrollIntoView({ block: "nearest" }),
    [at]
  );
  // The scope's pill slides to the scope picked
  useLayoutEffect(() => {
    const on = bar.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (on) {
      for (const [k, v] of [
        ["--x", on.offsetLeft],
        ["--y", on.offsetTop],
        ["--w", on.offsetWidth],
        ["--h", on.offsetHeight],
      ] as const) {
        bar.current!.style.setProperty(k, `${v}px`);
      }
    }
  }, [scope]);

  // While an IME composes, its keys are its own: Enter takes its word, the arrows walk its candidates
  const keys = (e: KeyboardEvent) => {
    if (e.isComposing) {
      return;
    }
    if (e.key === "ArrowDown") {
      (e.preventDefault(), setAt(Math.min(at + 1, shown.length - 1)));
    } else if (e.key === "ArrowUp") {
      (e.preventDefault(), setAt(Math.max(at - 1, 0)));
    } else if (e.key === "Enter") {
      (e.preventDefault(), shown[at] && pick(shown[at]!.i, at));
    } else if (e.key === "Tab") {
      (e.preventDefault(), setQ(cycle(q, e.shiftKey)));
    }
  };
  const asked = historyOf(q);
  const empty =
    scope === "history"
      ? !asked.contents && !asked.message
        ? "Type contents:word, with path:src/ or message:word: the commits whose added or removed lines held it."
        : found?.q === q
          ? "why" in found
            ? found.why
            : "No commit matches that."
          : "Searching the history…"
      : scope === "file" && !open
        ? "Open a file in Files, or pick a change, to go to its symbols."
        : scope === "line" && !open
          ? "Open a file in Files first: then :42 goes to its line 42."
          : scope === "file" && !outline
            ? "Reading the file…"
            : scope === "symbols" && !text
              ? "Type a name: the symbols tree docs name match as you type, and a whole name is looked up in the code."
              : `Nothing matches “${text || q}”.`;
  let last = "";
  return (
    <div class="scrim">
      <div ref={box} class="palette" role="dialog" aria-label="Command menu">
        <div class="pin">
          <Search size={18} />
          <input
            ref={input}
            value={q}
            onInput={(e) => setQ(e.currentTarget.value)}
            onKeyDown={keys}
            placeholder={ASK[scope]}
            aria-label="Search"
            role="combobox"
            aria-expanded={shown.length > 0}
            aria-controls="box-rows"
            aria-autocomplete="list"
            aria-activedescendant={shown[at] && `box-r${at}`}
          />
          <Keys k="close" />
        </div>
        <div
          class="box-scopes"
          ref={bar}
          role="group"
          aria-label="What to search"
        >
          {SCOPES.map((s) => (
            <button
              type="button"
              key={s.scope}
              aria-pressed={scope === s.scope}
              onClick={() => (setQ(s.prefix + text), input.current?.focus())}
            >
              {s.prefix && <Keys chord={s.prefix} />}
              {s.label}
            </button>
          ))}
          <span class="box-tab faint">
            <Keys chord="Tab" /> next
          </span>
        </div>
        <div
          class="plist"
          ref={list}
          id="box-rows"
          role="listbox"
          aria-label="What it finds"
        >
          {shown.length === 0 && <div class="empty">{empty}</div>}
          {shown.map(({ i, hits, hint = i.hint }, n) => {
            const head = i.group === last ? "" : i.group;
            last = i.group;
            return (
              <div key={`${i.group}:${i.label}:${i.hint ?? ""}:${n}`}>
                {head && <div class="pg">{head}</div>}
                <div
                  class={`pi ${n === at ? "on" : ""}`}
                  id={`box-r${n}`}
                  role="option"
                  aria-selected={n === at}
                  onMouseMove={() => n !== at && setAt(n)}
                  onClick={() => pick(i, n)}
                >
                  <span class="pic">{i.icon}</span>
                  <span class="pl">{mark(i.label, hits)}</span>
                  {hint && (
                    <span class="ph">{mark(hint, placesOf(text, hint))}</span>
                  )}
                  {i.keys && <Keys k={i.keys} />}
                </div>
              </div>
            );
          })}
        </div>
        <div class="pf">
          <span>
            <Keys chord="ArrowUp" />
            <Keys chord="ArrowDown" /> move
          </span>
          <span>
            <Keys chord="Enter" /> open
          </span>
          <span>
            <Keys chord="?" /> prefixes
          </span>
          <span style={{ marginLeft: "auto" }}>
            {plural(shown.length, "result")}
          </span>
        </div>
      </div>
    </div>
  );
}

const mark = (s: string, hits: number[]) => {
  if (!hits.length) {
    return s;
  }
  const set = new Set(hits);
  const out: ComponentChildren[] = [];
  let run = "";
  let on = false;
  for (let i = 0; i <= s.length; i++) {
    const h = set.has(i);
    if (i === s.length || h !== on) {
      if (run) {
        out.push(on ? <mark key={i}>{run}</mark> : run);
      }
      run = "";
      on = h;
    }
    if (i < s.length) {
      run += s[i];
    }
  }
  return out;
};
