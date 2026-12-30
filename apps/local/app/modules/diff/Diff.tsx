import { revOf } from "@treefy/core";
import type { Review } from "@treefy/core";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";

import { Empty, Loading } from "../../shared/bits";
import { docView, hk, stats } from "../../shared/derive";
import { checkedAll } from "../../shared/first";
import { Grow, useKept } from "../../shared/grow";
import { sideOf, sides, twoSided, useWidth } from "../../shared/Hunk";
import {
  Alert,
  Check,
  Diff as DiffIcon,
  FileIcon,
  PanelRight,
} from "../../shared/icons";
import {
  controlOf,
  doubled,
  stillDown,
  keyName,
  stepTo,
  twice,
  inField,
  which,
} from "../../shared/keys";
import { filesDone, filesOf, span } from "../../shared/marks";
import { covered } from "../../shared/Modal";
import { tally } from "../../shared/noise";
import {
  flip,
  hidden,
  hides,
  NoiseMenu,
  useGenerated,
} from "../../shared/NoiseMenu";
import { around, onward, useLeft } from "../../shared/onward";
import { entryIn, prsHere } from "../../shared/prs";
import { flash, landFirst, reveal, revealCard } from "../../shared/scroll";
import { SideLine } from "../../shared/SideLine";
import { pressKey, tip } from "../../shared/Tip";
import { plural, store as kept } from "../../shared/util";
import {
  errors,
  fill,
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
  toast,
  writeNote,
} from "../../store";
import type { Entry } from "../../types";
import { findOpen } from "../find/FindBar";
import { cardsOf } from "../review/cards";
import type { Item } from "../review/cards";
import { ChangeCard, pressed } from "../review/ChangeCard";
import { FileCount, Head } from "../review/Head";
import { useUnits } from "../review/news";
import { Message, textInView, textRead, useMessage } from "../review/PrText";
import {
  check,
  hunkIn,
  openMore,
  openPr,
  said,
  titlesOf,
} from "../review/Review";
import { flipSince, startAt, TURN, useSince, useStill } from "../review/since";
import { judgeKey, useLooked, useViewed, VerdictBar } from "../review/Verdict";
import { useAltWheel, wheelStop } from "../review/wheel";
import { byTab } from "../shell/pages";
import { firstEntry } from "../shell/Shell";
import { FilesPane } from "./FilesPane";
import { diffItems, keysOf } from "./items";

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

/** The change's cards, a file each, beside the list of its files; the keys walk the cards as they walk Review's changes. */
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
  const m = marks.value;
  const views = useMemo(
    () => review.docs.map((d) => docView(review, d)),
    [review]
  );
  // Review's marks: a card's check here marks what Review's does
  const u = useUnits(review, views);
  const titles = useMemo(() => titlesOf(p.catalog, review), [p, review]);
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
  // Since your last check, or all of the change
  const { since, news } = useSince(id, u, review);
  const old = (it: Item) => !!news?.old.has(u.change.get(it.key) ?? "");
  const fresh = news ? all.filter((it) => !old(it)) : all;
  const items = fresh.filter(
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
  // In a change of many files, a frame after the cards: they never wait for it
  const [listed, setListed] = useState(byFile.size < 60);
  useEffect(() => {
    const t = setTimeout(() => setListed(true), 0);
    return () => clearTimeout(t);
  }, []);
  const flipFiles = () =>
    setShowFiles((was) => (kept.set("treefy:diff-files", !was), !was));
  const pane = useRef<HTMLElement>(null);
  // A rewritten change opens old beside new where the pane is wide enough
  useWidth(pane);
  // Its PR's message, in the page's corner, as Review has it
  const prs = prsHere().get(id) ?? [];
  const message = useMessage(prs);
  // The card a check just marked, kept in sight above the next; a press that waits for its second, and the word that a lone one didn't do it
  const acted = useRef<string>(undefined);
  const space = useRef<{ what: string; at: number }>(undefined);
  const lone = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pick = (it: Item) => patch({ file: it.f.path, hunk: it.i });
  // The switch turned, or the page come back to, the card read stays where it was, or gives way to the next that's new; one asked for by a note's place or the
  // find has all of the change back
  const { turned, inSight } = useStill(news, pane);
  const near = selItem ? [selItem.f.path] : inSight;
  const gone = news && all.find((x) => x.key === sel && old(x));
  useLayoutEffect(() => {
    if (gone && (turned || byTab(route.value))) {
      const i = all.indexOf(gone);
      const to =
        all.slice(i).find((x) => !old(x)) ??
        all.slice(0, i).findLast((x) => !old(x));
      patch({ file: to?.f.path, hunk: to?.i });
    } else if (gone) {
      since?.flip();
    }
  }, [gone, turned]);
  const cardEl = (key?: string) =>
    key === undefined ? undefined : hunkIn(pane.current, key)?.closest(".chg");
  // Opened with no card picked, the first card's first change in view, not its file's first line
  useLayoutEffect(() => {
    if (!sel) {
      landFirst(pane.current);
    }
  }, []);
  // What the keys pick heads the pane, the card a check marked above it, shut; a press on a card moves nothing
  useLayoutEffect(() => {
    const marked = cardEl(acted.current);
    const quiet = pressed();
    acted.current = undefined;
    if (!quiet && sel) {
      revealCard(cardEl(sel), marked, sel);
    }
  }, [sel]);
  // The way you read, as the keys last went: a check goes on that way, and never back (ADR-171)
  const down = useRef(true);
  /** The cards left around one, in the files' order. */
  const leftBy = (key: string) =>
    around(
      cards.map((c) => c.its),
      // Its card may be gone from the page by its check, as the filter hides what's reviewed
      cards.findIndex((c) => c.its.some((x) => x.key === key)) === -1
        ? cards.filter(
            (c) => all.indexOf(c.its[0]!) < all.findIndex((x) => x.key === key)
          ).length - 0.5
        : cards.findIndex((c) => c.its.some((x) => x.key === key)),
      (its) => !keysOf(its, u).every((k) => marks.value.has(k))
    );
  const left = useLeft(sel, leftBy, (its) => {
    down.current = true;
    pick(its[0]!);
  });
  // A card's check, as Review's: by a key on to the next one left the way you read, by a press the page stays
  const checkCard = (its: Item[], on: boolean, key = false) => {
    const keys = keysOf(its, u);
    const has = (k: string) => marks.value.has(k);
    if (!keys.length) {
      return;
    }
    if (on ? keys.every(has) : !keys.some(has)) {
      return said(on);
    }
    if (!check(keys, on, u, titles, "code", true) || !on) {
      return;
    }
    const next = onward(leftBy(its[0]!.key), key ? down.current : true);
    if (!next) {
      left(its[0]!.key, key ? down.current : true);
    } else if (key && settings.value.advance) {
      if (down.current) {
        acted.current = its[0]!.key;
      }
      pick(next[0]!);
    }
  };
  // Each card is drawn again for what it shows alone, not as another is picked; its check goes by the list as it is then
  const drawn = useKept(review);
  const acts = useRef(checkCard);
  acts.current = checkCard;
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
  // F, anywhere, adds the card picked to the review session, with none its PR's message while it's open; the arrows scroll the cards
  useLayoutEffect(() => {
    here.note = () => {
      const h =
        selItem && selItem.i >= 0 ? selItem.f.hunks[selItem.i] : undefined;
      writeNote(
        selItem
          ? cardOf(selItem).length > 1
            ? { file: selItem.f.path }
            : { file: selItem.f.path, lines: span(h) }
          : textInView()
      );
    };
    here.read = () => textRead() ?? pane.current;
    return () => void ((here.note = undefined), (here.read = undefined));
  });
  // The tree motions, as Review's changes side takes them: W and S a card at a time, never past the ends; Space marks the card and
  // goes on, Ctrl and Space unmarks it, Shift and Space folds it; Enter twice marks every change listed, Backspace twice unmarks
  // them; Alt and W or S goes a change on or back, with Shift opens more of the file, V old beside new, Shift and Q what moved since your review.
  // Attached before the paint: a key right behind another acts on what that one picked
  useLayoutEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (inField(e) || covered()) {
        return;
      }
      // Space and Enter on a control the keys focused are the control's; after a click they're the pick's
      const control = controlOf(e.target, document.documentElement);
      let k = which(e, [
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
      if (stillDown(e, k)) {
        return;
      }
      // What a key picks comes into view, whatever a press picked before it; a press only counts twice with no key between
      pressed();
      acted.current = undefined;
      const last = space.current;
      space.current = undefined;
      clearTimeout(lone.current);
      const item = selItem ?? inView();
      const card = item && cardOf(item);
      if (k === "act" && card && settings.value.doubleSpace) {
        if (doubled(card[0]!.key, e, toast) === "wait") {
          return;
        }
        if (keysOf(card, u).every((x) => marks.value.has(x))) {
          k = "uncheck";
        }
      }
      const el = () => card && cardEl(card[0]!.key);
      if (k === "up" || k === "down" || k === "jumpUp" || k === "jumpDown") {
        down.current = k === "down" || k === "jumpDown";
      }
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
        // What it marks comes into view first, lit when it was out of sight
        if (!selItem) {
          pick(card[0]!);
        }
        if (reveal(el(), false)) {
          flash(el());
        }
        checkCard(card, k === "act", true);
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
        flipSince(since);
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
        openPr(prs[0]?.url);
      } else if (k === "description") {
        message.flip();
      } else if (k === "rightPanel") {
        flipFiles();
      } else if (k === "approve" || k === "changes") {
        // The verdict, Review's: R approves, Shift and R asks for changes, each pressed again taking it back
        judgeKey(k, id, review);
      }
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  });
  return (
    <div class="review">
      <Head
        review={review}
        entry={entry}
        says={
          <span class="num counts">
            <span class="plus">+{st.added}</span>{" "}
            <span class="minus">−{st.removed}</span>
          </span>
        }
        count={
          <FileCount
            files={byFile.size}
            done={done}
            mine={keysOf(all, u)}
            shown={() => keysOf(items, u)}
            u={u}
            titles={titles}
            since={since}
          />
        }
      >
        <VerdictBar entry={id} r={review} />
        <NoiseMenu
          counts={tally(
            fresh.map((it) => [it.f, m.has(u.change.get(it.key) ?? ""), it.i]),
            gen
          )}
          off={fresh.length - items.length}
          what="changes"
        />
        <button
          type="button"
          class="iconbtn ptoggle"
          onClick={flipFiles}
          aria-pressed={showFiles}
          aria-label="The list of files"
          {...tip(
            showFiles ? "Hide the list of files" : "Show the list of files",
            "rightPanel"
          )}
        >
          <PanelRight />
        </button>
      </Head>
      <div class={`diffpanes ${showFiles ? "" : "nofiles"}`}>
        <section class="pane chgpane" ref={pane} aria-label="The changes">
          {cards.length ? (
            <div class="chglist">
              <Grow
                count={cards.length}
                at={startAt(
                  near,
                  inSight ? cards.map((c) => [c.its[0]!.f.path]) : []
                )}
                of={inSight && `${!news}`}
                {...TURN}
              >
                {(from, to) =>
                  cards.slice(from, to).map(({ its, lead }) => {
                    const { key } = its[0]!;
                    const on = its.some((x) => x.key === sel);
                    return drawn(
                      key,
                      [
                        review,
                        u,
                        news,
                        on,
                        lead,
                        its.map((x) => x.i).join(","),
                      ],
                      () => (
                        <ChangeCard
                          key={key}
                          its={its}
                          review={review}
                          u={u}
                          news={news}
                          sel={on}
                          lead={lead}
                          must
                          onPick={() => {
                            down.current = true;
                            pick(its[0]!);
                          }}
                          onCheck={() =>
                            acts.current(
                              its,
                              !keysOf(its, u).every((k) => marks.value.has(k))
                            )
                          }
                        />
                      )
                    );
                  })
                }
              </Grow>
            </div>
          ) : news && !fresh.length ? (
            <Empty icon={<Check size={20} />} title="Nothing new to you">
              You've read all of it since your last check.{" "}
              <button type="button" class="linkish" onClick={since?.flip}>
                Show all of the change
              </button>
            </Empty>
          ) : all.length ? (
            <Empty
              icon={<Check size={20} />}
              title={`${plural(fresh.length - items.length, "change")} hidden`}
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
          <aside class="pane filespane" aria-label="The changed files">
            {listed && (
              <FilesPane
                review={review}
                u={u}
                titles={titles}
                gen={gen}
                current={r.file}
                onPick={(path) => {
                  const it = all.find((x) => x.f.path === path);
                  // Whatever a press on a card picked before it, its card comes up, the one picked already too
                  pressed();
                  if (it && it.f.path === r.file) {
                    revealCard(cardEl(sel), undefined, sel);
                  } else if (it) {
                    pick(it);
                  }
                }}
              />
            )}
          </aside>
        )}
        <Message {...message} entry={id} />
      </div>
    </div>
  );
}
