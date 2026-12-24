import { effect, signal } from "@preact/signals";
import { useEffect } from "preact/hooks";

import { answered, graphs, refOf, repoName, turns } from "../../shared/prs";
import { chime } from "../../shared/sound";
import { store as kept } from "../../shared/util";
import {
  loadNotes,
  name,
  notes,
  project,
  resolvedHere,
  settings,
  src,
  toast,
} from "../../store";
import type { PrGraph } from "../../types";
import { readPrs } from "./Prs";

/** Whether to tell you when it's your turn, kept in this browser; and how many times it told you, so the bell rings each time. */
const turnsOn = signal(kept.get("treefy:turns", false));
const rang = signal(0);

/** Tells you, at once for all that's new, in the app alone: a chime, the bell's ring, and a toast for each; never the OS's notifications. */
function tell(news: { title: string; body: string }[]) {
  if (!news.length) {
    return;
  }
  const s = settings.value;
  if (s.sound) {
    chime("turn", s.volume);
  }
  rang.value++;
  for (const x of news) {
    toast(`${x.title}: ${x.body}`);
  }
}

// Each read of the PRs against the one before, per project and repo: an agent's branch with new commits, a check that started failing
let before = new Map<string, PrGraph>();
effect(() => {
  const now = new Map(
    graphs.value.map((g) => [`${name.peek()}\n${g.repo ?? ""}`, g])
  );
  const was = before;
  before = now;
  if (!turnsOn.peek()) {
    return;
  }
  const news = [...now].flatMap(([key, g]) => {
    const old = was.get(key);
    return old && old !== g
      ? turns(old, g, g.repo ? g.on : project.peek()?.head.branch)
      : [];
  });
  tell(
    news.map((t) => {
      const what = t.pr.number ? `${refOf(t.pr)} ${t.pr.title}` : t.pr.title;
      const where = t.pr.repo ? ` in ${repoName(t.pr.repo)}` : "";
      return t.kind === "commits"
        ? { title: `New commits on ${t.pr.head}${where}`, body: what }
        : {
            title: `Checks failing on ${t.pr.number ? refOf(t.pr) : t.pr.head}`,
            body: t.pr.checks!.failing.map((f) => f.name).join(", ") || what,
          };
    })
  );
});

// The session's notes against the ones before, whoever read them again (the server's word of a change, the open session, this bell):
// one your agent answered since is news, never one you resolved here yourself
let noted = notes.peek();
effect(() => {
  const was = noted;
  noted = notes.value;
  if (!turnsOn.peek()) {
    return;
  }
  tell(
    answered(was, noted)
      .filter((n) => !resolvedHere.has(n.id))
      .map((n) => ({
        title: "Your agent answered a note",
        body: (n.reply || n.text).split("\n")[0]!.slice(0, 140),
      }))
  );
});

const Bell = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.6"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 2h-15z" />
    <path d="M10 20.5a2 2 0 0 0 4 0" />
  </svg>
);

/**
 * Told when it's your turn: while the tab is open, the PRs and the session's notes are read every 20 seconds, and an agent's new
 * commits, a check that starts failing or an answer to a note chime and say so in a toast. The OS's notifications are never asked for.
 */
export function TurnBell() {
  const on = turnsOn.value;
  useEffect(() => {
    if (!on || src.value.snapshot) {
      return;
    }
    const tick = () => {
      readPrs().catch(() => {});
      void loadNotes(true);
    };
    tick();
    const t = setInterval(tick, 20_000);
    return () => clearInterval(t);
  }, [on, name.value]);
  if (src.value.snapshot) {
    return null;
  }
  const flip = () => {
    const next = !on;
    turnsOn.value = next;
    kept.set("treefy:turns", next);
    if (!next) {
      return toast("I won't tell you when it's your turn");
    }
    // What's news counts from the next read on, not from whatever was read before the bell was on
    before = new Map();
    // The sound you'll hear; and a press lets the page play it from now on
    if (settings.value.sound) {
      chime("turn", settings.value.volume);
    }
    toast("I'll chime and say so here when it's your turn");
  };
  return (
    <button
      type="button"
      class={`iconbtn pbell ${on ? "on" : ""}`}
      aria-pressed={on}
      aria-label="Tell me when it's my turn"
      title={
        on
          ? "Telling you when it's your turn: an agent's new commits, a failing check, an answer to a note. Press to stop."
          : "Tell me when it's my turn: an agent's new commits, a failing check, an answer to a note"
      }
      onClick={flip}
    >
      <span key={rang.value} class={`pbell-i ${rang.value ? "rung" : ""}`}>
        <Bell />
      </span>
    </button>
  );
}
