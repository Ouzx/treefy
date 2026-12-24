import { useSignal } from "@preact/signals";
import type { Signal } from "@preact/signals";
import { symbolLines } from "@treefy/core";
import type { ComponentChildren } from "preact";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";

import { Avatar, Badge, Empty, Loading, Seg } from "../../shared/bits";
import { outlineOf } from "../../shared/box";
import { Crumbs } from "../../shared/Crumbs";
import { body } from "../../shared/derive";
import { CodeHistory, Outline } from "../../shared/FileSide";
import type { Naming } from "../../shared/FileSide";
import { FlowTree } from "../../shared/FlowTree";
import { paint, useTokens } from "../../shared/highlight";
import { dragLines, widest } from "../../shared/Hunk";
import {
  Book,
  Code,
  External,
  FileIcon,
  History,
  PanelRight,
} from "../../shared/icons";
import { inField, which } from "../../shared/keys";
import { parts } from "../../shared/md";
import { SideLine } from "../../shared/SideLine";
import { useText } from "../../shared/text";
import { tip as keyTip } from "../../shared/Tip";
import { model } from "../../shared/tree";
import { ago, store as kept, plural } from "../../shared/util";
import { VList } from "../../shared/VList";
import type { VApi } from "../../shared/VList";
import { here, openInEditor, openOnGitHub } from "../../shared/where";
import {
  changes,
  go,
  name,
  project,
  reviews,
  route,
  src,
  here as viewHere,
} from "../../store";
import { binaryOf, imageType } from "../../types";
import type { Blame } from "../../types";
import { resolveDoc } from "../docs/Docs";
import { BinaryFile, ImageFile } from "./BinaryFile";
import { blameOn, filterFiles } from "./Files";

export function Viewer({
  path,
  names,
  line,
  to,
  symbol,
  files,
  onFile,
}: {
  path: string;
  names: Naming[];
  line?: number;
  to?: number;
  symbol?: string;
  files: readonly string[];
  onFile: (path: string) => void;
}) {
  const r = route.value;
  const review = r.entry ? reviews.value.get(r.entry) : undefined;
  const change = review?.files.find((f) => f.path === path || f.from === path);
  const at =
    r.entry && r.side && change ? { entry: r.entry, side: r.side } : undefined;
  // A file read before draws at once; a new one shows nothing for a moment rather than a spinner, as it rarely takes one
  const text = useText(path, at);
  const [hover, setHover] = useState<number | undefined>();
  // What shows beside the file, its outline or its history, kept in this browser
  const [panel, setPanel] = useState<{
    open: boolean;
    tab: "outline" | "history";
  }>(() => kept.get("treefy:files-panel", { open: true, tab: "outline" }));
  useEffect(() => kept.set("treefy:files-panel", panel), [panel]);
  const body$ = useRef<HTMLDivElement>(null);
  // The arrows scroll the file you read, whether or not W and S walk the files' tree
  useEffect(() => {
    viewHere.read = () => body$.current;
    return () => void (viewHere.read = undefined);
  }, []);
  // The lines picked in the view, by a selection over them: what its history tells of. A selection that ends at a line's very start leaves that line out
  const [picked, setPicked] = useState<[number, number]>();
  useEffect(() => {
    const pick = () => {
      const s = getSelection();
      if (!s || s.isCollapsed || !s.rangeCount) {
        return;
      }
      const r = s.getRangeAt(0);
      const row = (n: Node) =>
        (n instanceof Element ? n : n.parentElement)?.closest<HTMLElement>(
          ".fl"
        );
      const [a, b] = [row(r.startContainer), row(r.endContainer)];
      if (!a || !b || !body$.current?.contains(a) || a.closest(".pk-host")) {
        return;
      }
      const [x, y] = [
        Number(a.dataset.line),
        Number(b.dataset.line) - (r.endOffset === 0 && b !== a ? 1 : 0),
      ];
      setPicked((p) =>
        p?.[0] === Math.min(x, y) && p[1] === Math.max(x, y)
          ? p
          : [Math.min(x, y), Math.max(x, y)]
      );
    };
    document.addEventListener("selectionchange", pick);
    return () => document.removeEventListener("selectionchange", pick);
  }, []);
  // Blame: who last changed each line, `b` flips it for every file. A step goes to the blame before a change: the file as the
  // commit before it left it, which the blame itself holds, its line there aimed at
  const [blamed, setBlamed] = useState<Blame | string>();
  const [steps, setSteps] = useState<
    { rev: string; path: string; from: number; before: string }[]
  >([]);
  const step = blameOn.value ? steps.at(-1) : undefined;
  useEffect(() => {
    if (!blameOn.value) {
      return setSteps((s) => (s.length ? [] : s));
    }
    if (!src.value.blame) {
      return setBlamed("Blame needs the local server: treefy app.");
    }
    // The lines first, so a blame is of the text shown; the file written since, blamed again
    if (text === null) {
      return;
    }
    let live = true;
    setBlamed(undefined);
    src.value
      .blame(name.value, step?.path ?? path, step ? { rev: step.rev } : at)
      .then(
        (b) => live && setBlamed(b),
        (e: unknown) =>
          live && setBlamed(e instanceof Error ? e.message : String(e))
      );
    return () => {
      live = false;
    };
  }, [
    blameOn.value,
    path,
    at?.entry,
    at?.side,
    step?.rev,
    step?.path,
    step ? undefined : text,
  ]);
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (inField(e) || document.querySelector(".scrim, :popover-open")) {
        return;
      }
      const k = which(e, ["blame", "filter", "rightPanel"]);
      if (k) {
        e.preventDefault();
        if (k === "blame") {
          blameOn.value = !blameOn.value;
        } else if (k === "rightPanel") {
          setPanel((x) => ({ ...x, open: !x.open }));
        } else {
          filterFiles();
        }
      }
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  }, []);
  const bl = blameOn.value && typeof blamed === "object" ? blamed : undefined;
  // What the view shows: the file, else, a step back, the file before the change, null while it's read
  const shown = step
    ? bl
      ? bl.lines.map((l) => l.text).join("\n")
      : null
    : text;
  // A binary file's bytes never show: what it is, and a way to open it on your computer
  const bin = shown ? binaryOf(shown) : undefined;
  const lines = useMemo(
    () => (bin ? "" : (shown ?? "")).replace(/\n$/, "").split("\n"),
    [shown]
  );
  const cover = useMemo(() => {
    const byLine = new Map<number, Naming[]>();
    const whole: Naming[] = [];
    if (!text || step) {
      return { byLine, whole };
    }
    for (const n of names) {
      const span = n.symbol
        ? symbolLines(text, n.symbol)
        : n.line
          ? ([n.line, n.line] as [number, number])
          : undefined;
      if (!span) {
        whole.push(n);
        continue;
      }
      for (let i = span[0]; i <= span[1]; i++) {
        byLine.set(i, [...(byLine.get(i) ?? []), n]);
      }
    }
    return { byLine, whole };
  }, [text, names, step]);
  // The lines the change touches, on the file after it: its own side, or the working tree when the change is what's uncommitted there
  const after = at
    ? at.side === "head"
    : r.entry === `worktree:${project.value?.root}`;
  const touched = useMemo(() => {
    const set = new Set<number>();
    if (!change || !after || step) {
      return set;
    }
    for (const h of change.hunks) {
      let n = h.new;
      for (const l of body(h.lines)) {
        if (l[0] === "+") {
          set.add(n);
        }
        if (l[0] !== "-") {
          n++;
        }
      }
    }
    return set;
  }, [change, after, step]);
  // The lines to show: a symbol's, else a range or one line; a step back, the line the change started from
  const aim = useMemo(
    (): [number, number] | undefined =>
      step
        ? [step.from, step.from]
        : symbol && text
          ? symbolLines(text, symbol)
          : line
            ? [line, Math.max(to ?? line, line)]
            : undefined,
    [symbol, line, to, text, step]
  );
  const toks = useTokens(
    step?.path ?? path,
    (shown ?? "").replace(/\n$/, ""),
    aim?.[0]
  );
  // A line's HTML, kept by its tokens (shared/highlight.ts#paint): hovering a line renders the file again
  const html = (k: number) => paint(toks[k] ?? [{ text: lines[k] ?? "" }]);
  const list = useRef<VApi>(undefined);
  // A Markdown file reads as it renders, its trees drawn as trees; Source, a line or symbol aimed at, or the blame shows its lines
  const [view, setView] = useState<"preview" | "source">();
  useEffect(() => setView(undefined), [path]);
  const isMd = /\.(md|markdown)$/i.test(path);
  const preview =
    !blameOn.value &&
    !step &&
    (view ?? (line || symbol ? "source" : "preview")) === "preview";
  const prose = isMd && preview;
  // An image drawn, from the server; an SVG's source a press away
  const isSvg = /\.svg$/i.test(path) && !!src.value.image;
  const img =
    !!imageType(path) &&
    !!src.value.image &&
    !blameOn.value &&
    !step &&
    (!isSvg || preview);
  const mdParts = useMemo(
    () => (prose && shown ? parts(shown) : []),
    [prose, shown]
  );
  // In the prose, a wikilink opens its doc and a code reference its file
  const onProse = (e: MouseEvent) => {
    const t = e.target as HTMLElement;
    const wiki = t.closest<HTMLElement>("[data-doc]");
    const cat = project.value?.catalog;
    if (wiki && cat) {
      const to = resolveDoc(cat, wiki.dataset.doc!);
      if (to) {
        go({ view: "docs", doc: to });
      }
      return;
    }
    const ref = t.closest<HTMLElement>("[data-path]");
    if (ref) {
      go({
        view: "files",
        file: ref.dataset.path!,
        line: ref.dataset.line ? Number(ref.dataset.line) : undefined,
        symbol: ref.dataset.symbol,
      });
    }
  };
  // Brought into view as it's asked for; the file written after that moves nothing
  const went = useRef<{ to: string; at: number }>(undefined);
  useLayoutEffect(() => {
    if (!aim || !shown) {
      return;
    }
    const place = JSON.stringify([step?.rev, symbol, line, to]);
    if (went.current?.to === place && went.current.at !== changes.peek()) {
      return;
    }
    went.current = { to: place, at: changes.peek() };
    list.current?.show(aim[0] - 1, aim[1] > aim[0] ? "top" : "center");
  }, [aim, shown]);
  // Where `.` opens the editor: the line the pointer was on last, else the one aimed at
  useEffect(
    () => void (here.value = { path, line: aim?.[0] ?? 1, at }),
    [path, aim?.[0], at?.side]
  );
  // The file's outline, and the line at the top of the view: the symbols around it are the breadcrumbs, the ones begun above it stick
  const outline = useMemo(
    () => (shown ? outlineOf(step?.path ?? path, shown) : []),
    [path, shown]
  );
  // The line at the view's top, as the list tells it: only what follows it draws again as it moves (AtTop)
  const top = useSignal(1);
  // The crumbs and the outline follow it a tenth of a second behind, so a fast scroll draws only the scopes held at the top
  const late = useSignal(1);
  const lateBy = useRef(0);
  const follow = (line: number) => {
    top.value = line;
    lateBy.current ||= window.setTimeout(() => {
      lateBy.current = 0;
      late.value = top.value;
    }, 100);
  };
  useEffect(() => () => clearTimeout(lateBy.current), []);
  const toLine = (n: number) => list.current?.show(n - 1, "top");
  const tip = hover === undefined ? undefined : cover.byLine.get(hover);
  // The groups of lines one set of nodes covers, numbered: a hover lights its group by a rule, not by drawing every line again
  const groups = useMemo(() => {
    const out = new Map<Naming[], number>();
    for (const c of cover.byLine.values()) {
      if (!out.has(c)) {
        out.set(c, out.size);
      }
    }
    return out;
  }, [cover]);
  // A line number, pressed or dragged over, refers to those lines in the review session
  const pick = (e: PointerEvent) => dragLines(e, path);
  // A blamed line's commit opens its review, with its flows; what isn't committed yet, the working tree's
  const openCommit = (rev: string) => {
    const here = project.value?.root && `worktree:${project.value.root}`;
    if (!/^0+$/.test(rev)) {
      go({ view: "review", entry: `commit:${rev}` });
    } else if (here && project.value!.entries.some((e) => e.id === here)) {
      go({ view: "review", entry: here });
    }
  };
  // Each commit's age among the file's, newest 100%: its line in the gutter warms with it
  const ages = useMemo(() => {
    const t = Object.values(bl?.commits ?? {}).map(
      (c) => Date.parse(c.date) || Date.now()
    );
    const [lo, hi] = [Math.min(...t), Math.max(...t)];
    return new Map(
      Object.entries(bl?.commits ?? {}).map(([rev, c]) => [
        rev,
        `${hi > lo ? Math.round((((Date.parse(c.date) || hi) - lo) / (hi - lo)) * 100) : 100}%`,
      ])
    );
  }, [bl]);
  const [run, setRun] = useState<string>();
  // The lines, drawn near the view only (shared/VList.tsx), the room as wide as the widest so the view scrolls to its end
  const width = useMemo(() => ({ "--vn": String(widest(lines)) }), [lines]);
  // The same while what it draws is: the view's top line moves as it scrolls, and a new one would draw every row again
  const row = useMemo(
    () => (k: number) => {
      const n = k + 1;
      const c = cover.byLine.get(n);
      const b = bl?.lines[n - 1];
      const who = b && bl!.commits[b.rev];
      const first = b && bl!.lines[n - 2]?.rev !== b.rev;
      return (
        <div
          data-line={n}
          data-cov={c ? groups.get(c) : undefined}
          data-rev={b?.rev}
          class={`fl ${bl ? "blamed" : ""} ${c ? "covered" : ""} ${touched.has(n) ? "changed" : ""} ${aim && n >= aim[0] && n <= aim[1] ? "target" : ""}`}
        >
          {bl && (
            <span
              class={`bl ${first ? "first" : ""}`}
              style={b && { "--age": ages.get(b.rev) }}
              data-rev={b?.rev}
            >
              {first && who && (
                <>
                  <button
                    type="button"
                    class="bl-c"
                    title={`${who.subject}\n${who.author}, ${ago(who.date)}: open its review`}
                    onClick={() => openCommit(b.rev)}
                  >
                    <Avatar name={who.author || "?"} />
                    <span class="bl-s">{who.subject}</span>
                  </button>
                  <span class="bl-t">{ago(who.date)}</span>
                  {who.previous && (
                    <button
                      type="button"
                      class="bl-up"
                      title={`The blame before ${who.short}`}
                      aria-label={`The blame before ${who.short}`}
                      onClick={() =>
                        setSteps((s) => [
                          ...s,
                          {
                            rev: who.previous!.rev,
                            path: who.previous!.path,
                            from: b.from,
                            before: who.short,
                          },
                        ])
                      }
                    >
                      <History size={12} />
                    </button>
                  )}
                </>
              )}
            </span>
          )}
          <span
            class="ln"
            title="Add this line to the review session, or drag for more; shift-click to take the lines up to it"
            onPointerDown={pick}
          >
            {n}
          </span>
          <span class="cov" />
          <span class="src" dangerouslySetInnerHTML={{ __html: html(k) }} />
        </div>
      );
    },
    [lines, toks, cover, groups, touched, aim, path, bl, ages]
  );
  return (
    <section class="viewer">
      <div class="vhead">
        <AtTop top={late}>
          {(t) => (
            <Crumbs
              path={path}
              files={files}
              outline={outline}
              around={aroundOf(outline, t)}
              onFile={onFile}
              onSymbol={(s) =>
                go({
                  ...r,
                  view: "files",
                  file: path,
                  symbol: s.path,
                  line: undefined,
                })
              }
            />
          )}
        </AtTop>
        {at && (
          <Badge tone={at.side === "head" ? "green" : "red"}>
            {at.side === "head" ? "after the change" : "before the change"}
          </Badge>
        )}
        {!at && <Badge>working tree</Badge>}
        <Badge tone="blue">named by {plural(names.length, "node")}</Badge>
        <span class="spacer" />
        {change && (
          <button
            type="button"
            class="btn small"
            onClick={() =>
              go({
                view: "review",
                entry: r.entry,
                file: change.path,
                hunk: change.hunks.length ? 0 : -1,
              })
            }
          >
            <Code size={14} /> Show in the review
          </button>
        )}
        {!src.value.snapshot && project.value?.root && (
          <button
            type="button"
            class="btn small ghost vact"
            {...keyTip("Open in VS Code at the line you're on", "editor")}
            onClick={() => void openInEditor()}
          >
            <External size={13} /> VS Code
          </button>
        )}
        {project.value?.github && (
          <button
            type="button"
            class="btn small ghost vact"
            title="Open this line on GitHub"
            onClick={() => void openOnGitHub()}
          >
            <External size={13} /> GitHub
          </button>
        )}
        {(isMd || isSvg) && (
          <Seg
            value={prose || (isSvg && img) ? "preview" : "source"}
            onChange={(v) => {
              setView(v);
              if (v === "preview") {
                blameOn.value = false;
              }
            }}
            options={[
              { value: "preview", label: "Preview" },
              { value: "source", label: "Source" },
            ]}
          />
        )}
        <button
          type="button"
          class="btn small ghost"
          aria-pressed={blameOn.value}
          {...keyTip("Who last changed each line", "blame")}
          onClick={() => (blameOn.value = !blameOn.value)}
        >
          <History size={13} /> Blame
        </button>
        <button
          type="button"
          class={`iconbtn sm ${panel.open ? "on" : ""}`}
          aria-pressed={panel.open}
          {...keyTip("The file's outline and history", "rightPanel")}
          aria-label="The file's outline and history"
          onClick={() => setPanel({ ...panel, open: !panel.open })}
        >
          <PanelRight size={15} />
        </button>
      </div>
      {/* A row only for what stays: the blame before a commit, the blame's word, or the nodes over the whole file; a hovered line's
          nodes in it then, else floating over the code, so nothing moves under the pointer */}
      {(step ||
        (typeof blamed === "string" && blameOn.value) ||
        cover.whole.length > 0) && (
        <div class={`covtip ${step ? "bl-past" : ""}`}>
          {step ? (
            <>
              <History size={13} />
              <span>
                The blame before <b class="mono">{step.before}</b>:{" "}
                <span class="mono">{step.path}</span> as{" "}
                <span class="mono">{step.rev.slice(0, 7)}</span> left it
              </span>
              <span class="spacer" />
              {steps.length > 1 && (
                <button
                  type="button"
                  class="btn small ghost"
                  onClick={() => setSteps(steps.slice(0, -1))}
                >
                  Back a step
                </button>
              )}
              <button
                type="button"
                class="btn small"
                onClick={() => setSteps([])}
              >
                Back to now
              </button>
            </>
          ) : typeof blamed === "string" && blameOn.value ? (
            <span class="faint">{blamed}</span>
          ) : tip?.length ? (
            tip.map((n) => (
              <button
                type="button"
                key={`${n.doc}#${n.id}`}
                class="chip link"
                onClick={() => go({ view: "docs", doc: n.doc, node: n.id })}
                title={n.title}
              >
                <Book size={11} /> {n.node}
              </button>
            ))
          ) : (
            <>
              <span>The whole file:</span>
              {cover.whole.map((n) => (
                <button
                  type="button"
                  key={`${n.doc}#${n.id}`}
                  class="chip"
                  onClick={() => go({ view: "docs", doc: n.doc, node: n.id })}
                >
                  {n.node}
                </button>
              ))}
            </>
          )}
        </div>
      )}
      <div class="vmain">
        <div
          class="vbody"
          data-at={JSON.stringify({ file: path })}
          data-entry={at?.entry}
          data-side={at?.side}
          ref={body$}
          onMouseLeave={() => setHover(undefined)}
          onMouseOver={(e) => {
            // A peek open under a line is its own code, not that line's
            const n = (e.target as Element).closest(".pk-host")
              ? 0
              : Number(
                  (e.target as Element).closest<HTMLElement>(".fl")?.dataset
                    .line
                );
            if (n && here.value?.line !== n) {
              here.value = { path, line: n, at };
            }
            if (n && n !== hover && cover.byLine.has(n)) {
              setHover(n);
            }
            // Over the blame, the lines of the same commit around it light together
            const rev = (e.target as Element).closest<HTMLElement>(".bl")
              ?.dataset.rev;
            if (rev !== run) {
              setRun(rev);
            }
          }}
        >
          {tip && (
            <style>{`.vbody .fl[data-cov="${groups.get(tip)}"] { background: var(--accent-soft); }`}</style>
          )}
          {/* With no row above, a hovered line's nodes float over the code's top right, held there as it scrolls */}
          {!step &&
            !(typeof blamed === "string" && blameOn.value) &&
            !cover.whole.length &&
            !!tip?.length && (
              <div class="covfloat-at">
                <div class="covfloat" aria-hidden="true">
                  {tip.map((n) => (
                    <span key={`${n.doc}#${n.id}`} class="chip link">
                      <Book size={11} /> {n.node}
                    </span>
                  ))}
                </div>
              </div>
            )}
          {run && (
            <style>{`.vbody .fl[data-rev="${run}"] > .bl { background: var(--hover); color: var(--fg-2); }`}</style>
          )}
          <AtTop top={top}>
            {(t) => {
              const stuck = aroundOf(outline, t)
                .filter((s) => s.line < t)
                .slice(-4);
              return (
                stuck.length > 0 && (
                  // The first lines of the scopes the view is inside, held at its top; one pressed scrolls back to it
                  <div class="ss" aria-label="The scopes these lines are in">
                    <div class="ss-in">
                      {stuck.map((s) => (
                        <div
                          key={`${s.path}:${s.line}`}
                          class="ss-l"
                          role="button"
                          tabIndex={0}
                          title={`Back to ${s.path}`}
                          onClick={() => toLine(s.line)}
                          // Enter or Space, as a button's; Space's own page down kept from the code
                          onKeyDown={(e) =>
                            (e.key === "Enter" || e.key === " ") &&
                            (e.preventDefault(), toLine(s.line))
                          }
                        >
                          <span class="ln">{s.line}</span>
                          <span class="cov" />
                          <span
                            class="src"
                            dangerouslySetInnerHTML={{
                              __html: html(s.line - 1),
                            }}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )
              );
            }}
          </AtTop>
          {shown === null ? (
            <Loading
              text={step ? "Reading the blame before…" : "Reading the file…"}
            />
          ) : img && (shown !== undefined || change) ? (
            <ImageFile
              path={path}
              from={change?.from}
              status={change?.status}
              at={at}
            />
          ) : shown === undefined ? (
            <Empty icon={<FileIcon />} title="Not in this snapshot">
              {path} isn't on{" "}
              {at ? `the ${at.side} side of this change` : "disk"}
              {src.value.snapshot ? ", or this page didn’t keep it" : ""}.
            </Empty>
          ) : bin ? (
            <BinaryFile path={path} size={bin.size} at={at} />
          ) : prose ? (
            <div
              class="article prose mdv"
              onClick={onProse as unknown as (e: Event) => void}
            >
              {mdParts.map((p, i) =>
                "tree" in p ? (
                  <div class="treecard" key={i}>
                    <FlowTree
                      tree={model(p.tree).tree}
                      onRef={(pl) =>
                        go({
                          view: "files",
                          file: pl.path,
                          line: pl.line,
                          symbol: pl.symbol,
                        })
                      }
                    />
                  </div>
                ) : (
                  <div key={i} dangerouslySetInnerHTML={{ __html: p.html }} />
                )
              )}
            </div>
          ) : (
            <VList
              key={step?.path ?? path}
              count={lines.length}
              row={row}
              cls="flist"
              api={list}
              style={width}
              onTop={(i) => follow(i + 1)}
            />
          )}
        </div>
        {panel.open && shown && <SideLine name="outline" keys="inside" />}
        {panel.open && shown && (
          <aside
            class="vside"
            aria-label={panel.tab === "outline" ? "Outline" : "History"}
          >
            <div class="vside-h">
              <Seg
                value={panel.tab}
                onChange={(tab) => setPanel({ ...panel, tab })}
                options={[
                  { value: "outline", label: "Outline" },
                  { value: "history", label: "History" },
                ]}
              />
            </div>
            {panel.tab === "outline" ? (
              <AtTop top={late}>
                {(t) => (
                  <Outline
                    outline={outline}
                    names={names}
                    touched={touched}
                    inView={aroundOf(outline, t).at(-1)}
                    onSymbol={(s) =>
                      go({
                        ...r,
                        view: "files",
                        file: path,
                        symbol: s.path,
                        line: undefined,
                      })
                    }
                    onNode={(n) => go({ view: "docs", doc: n.doc, node: n.id })}
                  />
                )}
              </AtTop>
            ) : (
              <>
                <div class="hx-of">
                  {picked ? (
                    `Lines ${picked[0]}–${picked[1]}`
                  ) : symbol ? (
                    <span class="mono">{symbol}</span>
                  ) : (
                    "The whole file"
                  )}
                  {picked ? (
                    <button
                      type="button"
                      class="linkish"
                      onClick={() => setPicked(undefined)}
                    >
                      the whole file
                    </button>
                  ) : (
                    <span class="faint">· select lines for theirs</span>
                  )}
                </div>
                <CodeHistory
                  asks={[
                    picked
                      ? { path, lines: picked }
                      : symbol
                        ? { path, symbol }
                        : { path },
                  ]}
                  at={at}
                />
              </>
            )}
          </aside>
        )}
      </div>
    </section>
  );
}

/** The symbols around a line of a file's outline: the scopes it is inside, outermost first. */
const aroundOf = (outline: ReturnType<typeof outlineOf>, line: number) =>
  outline.filter((s) => s.line <= line && line <= s.end);

/** What follows the line at the view's top (`top`): drawn again alone as the line moves, never the whole view. */
function AtTop({
  top,
  children,
}: {
  top: Signal<number>;
  children: (line: number) => ComponentChildren;
}) {
  return <>{children(top.value)}</>;
}
