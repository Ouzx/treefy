import { revOf } from "@treefy/core";
import type { Review } from "@treefy/core";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";

import { Empty, EntryIcon, Loading, Ring } from "../../shared/bits";
import { docView, hk, repoShown, stats } from "../../shared/derive";
import { checkedAll } from "../../shared/first";
import { sideOf, sides, twoSided, useWidth } from "../../shared/Hunk";
import {
  Alert,
  Check,
  ChevronRight,
  Diff as DiffIcon,
  External,
  FileIcon,
  PanelRight,
} from "../../shared/icons";
import {
  controlOf,
  keyName,
  spaceDoes,
  stepTo,
  twice,
  inField,
  which,
} from "../../shared/keys";
import { filesDone, filesOf, span, units } from "../../shared/marks";
import { covered } from "../../shared/Modal";
import { tally } from "../../shared/noise";
import {
  flip,
  hidden,
  hides,
  NoiseMenu,
  useGenerated,
} from "../../shared/NoiseMenu";
import { PrMark, PrRefs } from "../../shared/PrMark";
import { entryIn, prsHere, refOf } from "../../shared/prs";
import {
  flash,
  landFirst,
  reveal,
  revealCard,
  unreveal,
} from "../../shared/scroll";
import { SideLine } from "../../shared/SideLine";
import { pressKey, tip } from "../../shared/Tip";
import { plural, store as kept } from "../../shared/util";
import {
  errors,
  fill,
  go,
  here,
  loadPrereview,
  loadReview,
  marks,
  patch,
  project,
  reviews,
  revNow,
  route,
  sessionOpen,
  settings,
  src,
  toast,
  writeNote,
} from "../../store";
import type { Entry, Pr } from "../../types";
import { findOpen } from "../find/FindBar";
import { InitNow } from "../overview/Overview";
import { cardsOf } from "../review/cards";
import type { Item } from "../review/cards";
import { ChangeCard, pressed } from "../review/ChangeCard";
import { FilesPane } from "../review/FilesPane";
import {
  descriptionOf,
  PrText,
  textInView,
  usePrBodies,
} from "../review/PrView";
import {
  AllButton,
  check,
  checkAll,
  flipSince,
  hunkIn,
  openMore,
  openPr,
  said,
  titlesOf,
  what,
} from "../review/Review";
import { judgeKey, useLooked, useViewed, VerdictBar } from "../review/Verdict";
import { useAltWheel, wheelStop } from "../review/wheel";
import { ZenHead } from "../review/ZenHead";
import { firstEntry } from "../shell/Shell";
import { diffItems, keysOf } from "./diff";

/** Diff: a plain review of a change, file by file as GitHub's Files changed, with Review's cards and keys; no tree docs needed. */
export function DiffView() {
  const p = project.value!;
  const r = route.value;
  const id = r.entry ?? firstEntry(p.entries)?.id;
  useEffect(() => {
    if (!r.entry && id) {
      fill({ entry: id });
    }
  }, [r.entry, id]);
  useEffect(() => {
    if (id) {
      loadReview(id).catch(() => {});
      void loadPrereview(id);
    }
  }, [id]);
  if (!id) {
    return (
      <Empty icon={<DiffIcon />} title="Nothing to review">
        This repo has no branch, worktree or commit to review yet.
      </Empty>
    );
  }
  const review = reviews.value.get(id);
  const err = errors.value.get(id);
  if (!review && err) {
    return (
      <Empty icon={<Alert />} title="This change can't be read">
        {err}
      </Empty>
    );
  }
  if (!review) {
    return <Loading text="Reading the change…" />;
  }
  return <Cards key={id} id={id} review={review} entry={entryIn(p, id)} />;
}

/** The change's cards, a file each, beside its files' list; the keys walk the cards as they walk Review's changes. */
function Cards({
  id,
  review,
  entry,
}: {
  id: string;
  review: Review;
  entry?: Entry;
}) {
  const p = project.value!;
  const r = route.value;
  const s = settings.value;
  const m = marks.value;
  const views = useMemo(
    () => review.docs.map((d) => docView(review, d)),
    [review]
  );
  // Review's marks: a card's check here marks what Review's does
  const u = useMemo(() => units(review, views), [review, views]);
  const titles = useMemo(() => titlesOf(p.catalog, review), [p, review]);
  const names = useMemo(
    () => new Map(views.map((v) => [v.doc.path, v.m.names])),
    [views]
  );
  // A look here is a look at the change, and marks made here remember its revision, as in Review
  useLooked(id, review);
  // A PR's files checked whole here marked Viewed on GitHub
  useViewed(id, u.files);
  useEffect(() => void (revNow.value = revOf(review)), [review]);
  const all = useMemo(() => diffItems(review), [review]);
  const st = useMemo(() => stats(review), [review]);
  // The files, as the header counts them: each one reviewed once every change in it is marked
  const byFile = useMemo(
    () =>
      filesOf(all.map((x) => ({ path: x.f.path, mark: u.change.get(x.key) }))),
    [all, u]
  );
  const done = filesDone(byFile, m);
  // The noise filter, Review's: what it hides, apart from the card picked
  const gen = useGenerated(review);
  const sel =
    r.file !== undefined && r.hunk !== undefined
      ? hk(r.file, r.hunk)
      : undefined;
  const items = all.filter(
    (it) =>
      it.key === sel ||
      !hides(it.f, m.has(u.change.get(it.key) ?? ""), gen, it.i)
  );
  const cards = cardsOf(items);
  const selItem = items.find((x) => x.key === sel);
  const cardOf = (it: Item) =>
    cards.find((c) => c.its.includes(it))?.its ?? [it];
  // The files' list beside the cards: on at first, kept as you leave it
  const [showFiles, setShowFiles] = useState(() =>
    kept.get("treefy:diff-files", true)
  );
  useEffect(() => kept.set("treefy:diff-files", showFiles), [showFiles]);
  const pane = useRef<HTMLElement>(null);
  // A rewritten change opens old beside new where the pane is wide enough
  useWidth(pane);
  // Its PR's message over the cards, open or folded as you left it (round 17)
  const prs = prsHere().get(id) ?? [];
  const [pr] = prs;
  const [msgOpen, setMsgOpen] = useState(() =>
    kept.get("treefy:diff-message", true)
  );
  const msgShown = Boolean(pr?.number && src.value.prBody && msgOpen);
  // The card a check just marked, kept in sight above the next; a press that waits for its second, and the word that a lone one didn't do it
  const acted = useRef<string>(undefined);
  const space = useRef<{ what: string; at: number }>(undefined);
  const lone = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pick = (it: Item) => patch({ file: it.f.path, hunk: it.i });
  const cardEl = (key?: string) =>
    key === undefined ? undefined : hunkIn(pane.current, key)?.closest(".chg");
  // Opened with no card picked, the first card's first change in view, not its file's first line; with its PR's message open over
  // them, the pane at its top, the message first, as a PR's page opens on its description, the PR read late too
  useLayoutEffect(() => {
    if (!sel && !msgShown) {
      landFirst(pane.current);
    }
  }, []);
  useLayoutEffect(() => {
    if (!sel && msgShown && pane.current) {
      unreveal(pane.current);
      pane.current.scrollTop = 0;
    }
  }, [pr?.number]);
  // What the keys pick heads the pane, the card a check marked above it, shut; a press on a card moves nothing
  useLayoutEffect(() => {
    const marked = cardEl(acted.current);
    const quiet = pressed();
    acted.current = undefined;
    if (!quiet && sel) {
      revealCard(cardEl(sel), marked, sel);
    }
  }, [sel]);
  // A card's check, as Review's: on to the next one left
  const checkCard = (its: Item[], to?: boolean) => {
    const keys = keysOf(its, u);
    const has = (k: string) => marks.value.has(k);
    if (!keys.length) {
      return;
    }
    const on = to ?? !keys.every(has);
    if (on ? keys.every(has) : !keys.some(has)) {
      return said(on);
    }
    check(keys, on, u, titles, "code", true);
    if (!on || !s.advance) {
      return;
    }
    const i = items.indexOf(its.at(-1)!);
    const next = [...items.slice(i + 1), ...items.slice(0, i)].find(
      (x) => !its.includes(x) && !has(u.change.get(x.key) ?? "")
    );
    if (next) {
      if (items.indexOf(next) > i) {
        acted.current = its[0]!.key;
      }
      pick(next);
    }
  };
  // The card heading the pane, under its held header: where the keys start when none is picked
  const inView = () => {
    const box = pane.current;
    if (!box) {
      return;
    }
    const top = Math.max(
      box.getBoundingClientRect().top,
      ...[...box.children].flatMap((c) =>
        getComputedStyle(c).position === "sticky"
          ? [c.getBoundingClientRect().bottom]
          : []
      )
    );
    const card = [...box.querySelectorAll<HTMLElement>(".chg[data-hunk]")].find(
      (c) => c.getBoundingClientRect().bottom > top + 1
    );
    return card && items.find((x) => x.key === card.dataset.hunk);
  };
  // At the list's end, the card at hand blinks and it says so
  const atEnd = (down: boolean, card: Element | null | undefined) => {
    flash(card, "edge");
    toast(`The ${down ? "last" : "first"} change`, "edge");
  };
  // Alt and the wheel, the next change or the one before, into the next card or the one before as a file runs out (round 15)
  const jump = (down: boolean) => {
    if (!pane.current) {
      return;
    }
    pressed();
    acted.current = undefined;
    const to = wheelStop(
      pane.current,
      cards.map((c) => c.its),
      sel,
      down
    );
    if (!to) {
      atEnd(down, cardEl(sel));
    } else if (to.key === sel) {
      revealCard(cardEl(sel), undefined, sel);
    } else {
      pick(to);
    }
  };
  useAltWheel(pane, jump);
  // F, anywhere, adds the card picked to the review session, with none its PR's message while it's in view; the arrows scroll the cards
  useEffect(() => {
    here.note = () => {
      const h =
        selItem && selItem.i >= 0 ? selItem.f.hunks[selItem.i] : undefined;
      writeNote(
        selItem
          ? cardOf(selItem).length > 1
            ? { file: selItem.f.path }
            : { file: selItem.f.path, lines: span(h) }
          : textInView(pane.current)
      );
    };
    here.read = () => pane.current;
    return () => void ((here.note = undefined), (here.read = undefined));
  });
  // The tree motions, as Review's changes side takes them: W and S a card at a time, never past the ends; Space marks the card and
  // goes on, Ctrl and Space unmarks it, Shift and Space folds it; Enter twice marks every change listed, Backspace twice unmarks
  // them; Alt and W or S goes a change on or back, with Shift opens more of the file, V old beside new, Shift and Q what moved since your review
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (inField(e) || covered()) {
        return;
      }
      // Space and Enter on a control the keys focused are the control's; after a click they're the pick's
      const control = controlOf(e.target, document.documentElement);
      const k = which(e, [
        "up",
        "down",
        "uncheck",
        "fold",
        "sinceWhole",
        "moreUp",
        "moreDown",
        "jumpUp",
        "jumpDown",
        "split",
        "space",
        "filter",
        "rightPanel",
        "approve",
        "changes",
        "github",
        "description",
        ...(control ? [] : (["act"] as const)),
        // Never while a field is open beside it: the review session's, the find's
        ...(control || sessionOpen.value || findOpen.value
          ? []
          : (["markNode", "unmarkNode"] as const)),
      ]);
      if (!k) {
        return;
      }
      e.preventDefault();
      // What a key picks comes into view, whatever a press picked before it; a press only counts twice with no key between
      pressed();
      acted.current = undefined;
      const last = space.current;
      space.current = undefined;
      clearTimeout(lone.current);
      const item = selItem ?? inView();
      const card = item && cardOf(item);
      const el = () => card && cardEl(card[0]!.key);
      if (k === "up" || k === "down") {
        // The card heading the pane, not picked yet, is picked first; at an end, it blinks and says so
        const list = cards.map((c) => c.its);
        const i = card ? list.indexOf(card) : -1;
        const j = selItem ? stepTo(list.length, i, k === "down") : i;
        const next = j === undefined ? undefined : list[j]?.[0];
        if (next) {
          pick(next);
        } else {
          atEnd(k === "down", el());
        }
      } else if (k === "act" || k === "uncheck") {
        if (!card) {
          return;
        }
        // What it marks comes into view first, lit when it was out of sight. With Double Space on, one Space only waits
        const what = card[0]!.key;
        const does =
          k === "uncheck"
            ? "unmark"
            : spaceDoes(
                s.doubleSpace,
                !e.repeat && twice(last, what, e.timeStamp)
              );
        if (!selItem) {
          pick(card[0]!);
        }
        if (reveal(el(), false)) {
          flash(el());
        }
        if (does === "wait") {
          space.current = { what, at: e.timeStamp };
          lone.current = setTimeout(
            () =>
              toast(
                "Double Space is on: Space twice marks it reviewed, or unmarks it"
              ),
            450
          );
        } else {
          checkCard(
            card,
            does === "mark" ? true : does === "unmark" ? false : undefined
          );
        }
      } else if (k === "markNode" || k === "unmarkNode") {
        // Twice, every change listed, as the list's All: the must-read ones left for their own check. Once, it says so
        const on = k === "markNode";
        if (e.repeat || !twice(last, k, e.timeStamp)) {
          space.current = { what: k, at: e.timeStamp };
          lone.current = setTimeout(
            () =>
              toast(
                `${keyName(k)} twice marks every change listed ${on ? "reviewed" : "not reviewed"}`
              ),
            450
          );
        } else {
          // Once all is checked, what the filter hides is unchecked too, as the button does
          const every = keysOf(all, u);
          const keys =
            !on && checkedAll(every, u.must, marks.value)
              ? every
              : keysOf(items, u);
          if (keys.length) {
            check(keys, on, u, titles, "code");
          }
        }
      } else if (k === "fold") {
        const c = el();
        if (c) {
          c.querySelector<HTMLElement>(":scope > .ch")?.click();
          requestAnimationFrame(() => reveal(c, false, true));
        }
      } else if (k === "sinceWhole") {
        flipSince(el());
      } else if (k === "moreUp" || k === "moreDown") {
        openMore(el(), pane.current, k === "moreUp");
      } else if (k === "jumpUp" || k === "jumpDown") {
        jump(k === "jumpDown");
      } else if (k === "split") {
        // As the card's button: only a card with old and new lines both turns
        const parts = selItem ? cardOf(selItem).filter((x) => x.i >= 0) : [];
        const hs = parts.map((x) => x.f.hunks[x.i]!);
        if (hs.some(twoSided)) {
          const on = !parts.some((x, j) => sideOf(x.key, hs[j]!));
          sides.value = new Map([
            ...sides.value,
            ...parts.map((x) => [x.key, on] as const),
          ]);
        }
      } else if (k === "space") {
        flip("space");
        toast(
          hidden.value.includes("space")
            ? "Whitespace-only changes hidden"
            : "Whitespace changes shown"
        );
      } else if (k === "filter") {
        pressKey(k, document);
      } else if (k === "github") {
        openPr(pr?.url);
      } else if (k === "description") {
        // Its PR's message folded or open, as its header does; a change with none says so
        if (pr?.number && src.value.prBody) {
          setMsgOpen((was) => {
            kept.set("treefy:diff-message", !was);
            return !was;
          });
        } else {
          toast("This change has no PR message");
        }
      } else if (k === "approve" || k === "changes") {
        // The verdict, Review's: R approves, Shift and R asks for changes, each pressed again taking it back
        judgeKey(k, id, review);
      } else {
        setShowFiles(!showFiles);
      }
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  });
  const repo = repoShown(review);
  // A repo with tree docs: no flows here, but the chips to the nodes that explain a change; with none, a line offers to set them up
  const docs = p.catalog.flows.length > 0;
  return (
    <div class="review">
      {/* One slim bar: the change and its size on the left, the SHAs in its tooltip; its progress, the verdict and the cards' tools on
          the right. On a narrow screen it wraps, nothing past the window's edge (ADR-120) */}
      <ZenHead
        review={review}
        entry={entry}
        where={r.file}
        done={done}
        total={byFile.size}
      >
        <div class="dbar">
          <span
            class="dtitle"
            title={
              repo
                ? `${prs.map((x) => `${refOf(x, prs.length > 1)} ${x.title}\n`).join("")}${repo.base.slice(0, 7)} → ${repo.head ? repo.head.slice(0, 7) : "working tree"}`
                : undefined
            }
          >
            {!pr && <EntryIcon entry={entry} />}
            <span class="mono">
              {pr ? <PrRefs prs={prs} /> : (entry?.label ?? what(review))}
            </span>
          </span>
          <span class="dfacts">
            <span class="plus">+{st.added}</span>{" "}
            <span class="minus">−{st.removed}</span>
            <span>{plural(byFile.size, "file")}</span>
          </span>
          <span
            class="progress"
            {...tip(
              "Files reviewed: a file counts once every change in it is marked, here or in Review"
            )}
          >
            <Ring done={done} total={byFile.size} />
            <span class="num">
              {done}/{byFile.size}
            </span>
          </span>
          {/* The verdict and the cards' tools, one group: on a phone's second line together, never split over two */}
          <span class="dtools">
            <VerdictBar entry={id} r={review} />
            {/* Check all while anything of the change is left; Uncheck all once all is, whatever the filter hides */}
            {all.length > 1 && (
              <AllButton
                done={checkedAll(keysOf(all, u), u.must, m)}
                held={
                  keysOf(all, u).filter((k) => u.must.has(k) && !m.has(k))
                    .length
                }
                what="every change listed"
                keyed
                onClick={() =>
                  checkAll(keysOf(all, u), keysOf(items, u), u, titles)
                }
              />
            )}
            {/* Its PR on GitHub, in a new tab: Shift and G, as in Review */}
            {pr?.url && (
              <button
                type="button"
                class="btn small ghost square"
                aria-label="Open its PR in a new tab"
                {...tip("Open its PR on GitHub in a new tab", "github")}
                onClick={() => openPr(pr.url)}
              >
                <External size={14} />
              </button>
            )}
            <NoiseMenu
              counts={tally(
                all.map((it) => [
                  it.f,
                  m.has(u.change.get(it.key) ?? ""),
                  it.i,
                ]),
                gen
              )}
              off={all.length - items.length}
              what="changes"
            />
            <button
              type="button"
              class="iconbtn ptoggle"
              onClick={() => setShowFiles(!showFiles)}
              aria-pressed={showFiles}
              aria-label="The changed files' list"
              {...tip(
                showFiles
                  ? "The changed files' list is on: hide it"
                  : "Show the changed files' list",
                "rightPanel"
              )}
            >
              <PanelRight />
            </button>
          </span>
        </div>
      </ZenHead>
      <div class={`diffpanes ${showFiles ? "" : "nofiles"}`}>
        <section class="pane chgpane" ref={pane} aria-label="The changes">
          {/* PRs in several repos, each one's in its own: the first as you left it, the others folded to their titles */}
          {src.value.prBody &&
            prs.map((x, i) => (
              <PrMessage
                key={`${x.repo}#${x.number}`}
                pr={x}
                named={prs.length > 1}
                entry={id}
                open={i ? undefined : msgOpen}
                onToggle={(on) => {
                  if (!i) {
                    setMsgOpen(on);
                    kept.set("treefy:diff-message", on);
                  }
                }}
              />
            ))}
          {!docs && (
            <div class="ncunder faint nodocs">
              No tree docs here yet, so the changes read file by file. Set
              treefy up, and Review reads them by their flows.
              <InitNow />
            </div>
          )}
          {cards.length ? (
            <div class="chglist">
              {cards.map(({ its, lead }) => (
                <ChangeCard
                  key={its[0]!.key}
                  its={its}
                  review={review}
                  u={u}
                  names={names}
                  titles={titles}
                  sel={its.some((x) => x.key === sel)}
                  lead={lead}
                  unexplained={docs}
                  onPick={() => pick(its[0]!)}
                  onCheck={() => checkCard(its)}
                  // A chip to a node that explains it opens that node in Review
                  onNode={(doc, node) =>
                    go({ view: "review", mode: "split", entry: id, doc, node })
                  }
                />
              ))}
            </div>
          ) : all.length ? (
            <Empty
              icon={<Check size={20} />}
              title={`${plural(all.length - items.length, "change")} hidden`}
            >
              The filter hides every change.{" "}
              <button
                type="button"
                class="linkish"
                onClick={() => (hidden.value = [])}
              >
                Show everything
              </button>
            </Empty>
          ) : (
            <Empty icon={<FileIcon />} title="No code changed">
              This change only touches tree docs: Review reads them.
            </Empty>
          )}
        </section>
        {showFiles && <SideLine name="files" keys />}
        {showFiles && (
          <aside class="pane filespane" aria-label="Changed files">
            <FilesPane
              review={review}
              u={u}
              titles={titles}
              gen={gen}
              current={r.file}
              unexplained={docs}
              onPick={(path) => {
                const it = all.find((x) => x.f.path === path);
                if (it) {
                  pick(it);
                }
              }}
            />
          </aside>
        )}
      </div>
    </div>
  );
}

/** Its PR's message over the cards, as Review's PR view draws a description, folded and opened on its header (round 17). */
function PrMessage({
  pr,
  named,
  entry,
  open: asked,
  onToggle,
}: {
  pr: Pr;
  /** Beside another repo's: its own repo said too. */
  named: boolean;
  entry: string;
  /** Open or folded as its parent keeps it; left out, folded till it's pressed. */
  open?: boolean;
  onToggle: (open: boolean) => void;
}) {
  const [own, setOwn] = useState(false);
  const open = asked ?? own;
  const [text] = usePrBodies(open ? [pr] : []);
  return (
    <details
      class="dmsg"
      open={open}
      onToggle={(e) => {
        const on = (e.currentTarget as HTMLDetailsElement).open;
        setOwn(on);
        onToggle(on);
      }}
    >
      <summary
        class="dmsg-head"
        {...tip("Show or hide its PR's message", "description")}
      >
        <ChevronRight size={14} class="dmsg-chev" />
        <PrMark prs={[pr]} />
        <span class="dmsg-title">
          <span class="faint">{refOf(pr, named)}</span> {pr.title}
        </span>
        <span class="dmsg-ref mono">
          {pr.head} → {pr.base}
        </span>
      </summary>
      <div class="dmsg-body article prose mdv" data-at={descriptionOf(pr)}>
        <PrText text={text} entry={entry} repo={pr.repo} />
      </div>
    </details>
  );
}
