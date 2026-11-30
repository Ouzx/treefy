import { bindReview } from "@/modules/landing/review.ts";
import { toggle } from "@/shared/tree/fold.ts";

/**
 * The hero's stage (Stage.astro), played by a drawn cursor: it glides to a control, hovers it as a pointer would, and presses it,
 * the press handled by the review's own handlers (review.ts), as the visitor's would be in the section below. The visitor's own
 * presses never reach it. Time runs only while the stage is in view, the tab is shown and the visitor hasn't paused it; with less
 * motion asked for, it holds one still frame: the app in front, a node picked and its change reviewed.
 */
const ease = (k: number) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);
const frame = () =>
  // oxlint-disable-next-line promise/avoid-new -- a frame has no promise-returning platform API.
  new Promise<number>((resolve) => {
    requestAnimationFrame(resolve);
  });

const q = (root: Element, selector: string) =>
  root.querySelector<HTMLElement>(selector);

const play = (stage: HTMLElement) => {
  const scene = stage.querySelector<HTMLElement>(".st-scene");
  const app = stage.querySelector<HTMLElement>("[data-app]");
  const claude = stage.querySelector<HTMLElement>("[data-claude]");
  const review = stage.querySelector<HTMLElement>("[data-review]");
  const cursor = stage.querySelector<HTMLElement>("[data-cursor]");
  const ring = stage.querySelector<HTMLElement>("[data-press]");
  const button = stage.querySelector<HTMLButtonElement>("[data-play]");
  if (!(scene && app && claude && review && cursor && ring && button)) {
    return;
  }
  const { reset } = bindReview(review);

  // The visitor's own presses never change the demo; hovering it still shows (the drawn cursor's presses aren't trusted)
  scene.addEventListener(
    "click",
    (event) => {
      if (event.isTrusted) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    true
  );

  const node = (id: number) => q(review, `.grp[data-node="${id}"]`);
  const change = (id: string) => q(review, `[data-change="${id}"]`);
  const answer = q(review, "[data-answer]");
  const answerSaid = answer?.textContent ?? "";

  /** The one still frame: the app in front, the first node picked and its change reviewed, as a visitor would leave it. */
  const still = () => {
    scene.dataset.scene = "app";
    node(2)?.querySelector<HTMLElement>(".nm")?.click();
    change("delay")?.querySelector<HTMLElement>("[data-check-change]")?.click();
  };
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    still();
    return;
  }

  // The clock: it runs while the stage is in view, its tab shown and the visitor hasn't paused it
  let wanted = true;
  let seen = false;
  let playing = false;
  let wake: (() => void) | undefined;
  const sync = () => {
    playing = wanted && seen && !document.hidden;
    stage.toggleAttribute("data-paused", !playing);
    if (playing && wake) {
      wake();
      wake = undefined;
    }
  };
  const resumed = () =>
    playing
      ? Promise.resolve()
      : // oxlint-disable-next-line promise/avoid-new -- the clock waits on the visitor or the page, not on a promise.
        new Promise<void>((resolve) => {
          wake = resolve;
        });
  /** Waits this long of the stage's own time: paused, it waits on. */
  const sleep = async (ms: number) => {
    let left = ms;
    while (left > 0) {
      // oxlint-disable-next-line no-await-in-loop -- time passes a frame at a time.
      await resumed();
      const t = performance.now();
      // oxlint-disable-next-line no-await-in-loop -- as above.
      await frame();
      if (playing) {
        left -= performance.now() - t;
      }
    }
  };

  new IntersectionObserver(
    (entries) => {
      seen = entries.some((entry) => entry.isIntersecting);
      sync();
    },
    { threshold: 0.2 }
  ).observe(scene);
  document.addEventListener("visibilitychange", sync);
  button.hidden = false;
  button.addEventListener("click", () => {
    wanted = !wanted;
    stage.toggleAttribute("data-held", !wanted);
    button.setAttribute(
      "aria-label",
      (wanted ? button.dataset.pauseLabel : button.dataset.playLabel) ?? ""
    );
    sync();
  });

  // The steps below the stage: the one playing lit, its bar filling over about as long as it plays
  const steps = [...stage.querySelectorAll<HTMLElement>("[data-step]")];
  const step = (name: string, ms: number) => {
    stage.style.setProperty("--dur", `${ms}ms`);
    for (const each of steps) {
      each.classList.toggle("on", each.dataset.step === name);
    }
  };

  // The drawn pointer, where it is in the scene, and what it rests on
  let at = { x: 0, y: 0 };
  let over: HTMLElement[] = [];
  const place = (x: number, y: number) => {
    at = { x, y };
    cursor.style.transform = `translate(${x}px, ${y}px)`;
  };
  const pointOf = (target: Element, ox = 0.5, oy = 0.5) => {
    const box = scene.getBoundingClientRect();
    const rect = target.getBoundingClientRect();
    return {
      x: rect.left - box.left + rect.width * ox,
      y: rect.top - box.top + rect.height * oy,
    };
  };
  const hover = (target?: HTMLElement) => {
    for (const each of over) {
      each.classList.remove("is-hover");
    }
    over = target
      ? [target, target.closest<HTMLElement>(".grp")].filter(
          (each): each is HTMLElement => Boolean(each)
        )
      : [];
    for (const each of over) {
      each.classList.add("is-hover");
    }
  };
  /** Scrolls the pane a target sits in until it shows, as a wheel would. */
  const into = async (target: HTMLElement) => {
    const pane = [
      target.closest<HTMLElement>(".rv-code"),
      target.closest<HTMLElement>(".rv-flow"),
      target.closest<HTMLElement>(".rv-body"),
    ].find((each) => each && each.scrollHeight > each.clientHeight + 1);
    if (!pane) {
      return;
    }
    const view = pane.getBoundingClientRect();
    const rect = target.getBoundingClientRect();
    const by =
      rect.bottom > view.bottom - 16
        ? rect.bottom - view.bottom + 48
        : Math.min(0, rect.top - view.top - 48);
    const from = pane.scrollTop;
    for (let t = 0; t <= 1; t += 1 / 18) {
      pane.scrollTop = from + by * ease(t);
      // oxlint-disable-next-line no-await-in-loop -- a scroll eases a frame at a time.
      await sleep(16);
    }
  };
  /** Moves the pointer onto a target, along a slight arc, as a hand would, following it if it moves; then rests on it. */
  const glide = async (target: HTMLElement | null, ms = 800) => {
    if (!target) {
      return;
    }
    await into(target);
    hover();
    const from = { ...at };
    let gone = 0;
    while (gone < ms) {
      // oxlint-disable-next-line no-await-in-loop -- the pointer moves a frame at a time.
      await resumed();
      const t = performance.now();
      // oxlint-disable-next-line no-await-in-loop -- as above.
      await frame();
      if (playing) {
        gone += performance.now() - t;
        const k = ease(Math.min(1, gone / ms));
        const to = pointOf(target);
        const bow =
          Math.sin(k * Math.PI) *
          Math.min(28, Math.hypot(to.x - from.x, to.y - from.y) * 0.08);
        place(
          from.x + (to.x - from.x) * k + bow,
          from.y + (to.y - from.y) * k - bow
        );
      }
    }
    hover(target);
  };
  /** A press where the pointer rests: the ring, the control giving a little, then the press itself. */
  const press = async (
    target: HTMLElement | null,
    act = () => target?.click()
  ) => {
    if (!target) {
      return;
    }
    ring.animate(
      [
        {
          opacity: 0.9,
          transform: `translate(${at.x}px, ${at.y}px) scale(0.4)`,
        },
        {
          opacity: 0,
          transform: `translate(${at.x}px, ${at.y}px) scale(1.25)`,
        },
      ],
      { duration: 450, easing: "ease-out" }
    );
    target.classList.add("is-press");
    await sleep(110);
    target.classList.remove("is-press");
    act();
  };
  /** Types words into an element, a few keys a frame. */
  const type = async (element: HTMLElement | null, words: string, ms = 28) => {
    if (!element) {
      return;
    }
    for (let i = 1; i <= words.length; i += 1) {
      element.textContent = words.slice(0, i);
      // oxlint-disable-next-line no-await-in-loop -- one key after another.
      await sleep(ms);
    }
  };

  const reviewIn = q(claude, "[data-review-in]");
  const command = q(claude, "[data-cmd]");
  const commandSaid = command?.textContent ?? "";
  const printed = [
    ...claude.querySelectorAll<HTMLElement>("[data-out] > span"),
  ];
  const said = q(claude, "[data-said]");
  const rows = [...claude.querySelectorAll<HTMLElement>(".rp-row")];
  const shown = () => claude.offsetParent !== null;

  /** Claude's side: it runs treefy review, says what it did, and its tree draws in; the pointer presses Review in treefy. */
  const agent = async (first: boolean) => {
    scene.dataset.scene = "claude";
    if (first) {
      step("claude", 2000);
      await sleep(700);
    } else {
      step("agent", 3200);
      await type(command, commandSaid, 45);
      await sleep(250);
      for (const line of printed) {
        line.classList.add("on");
        // oxlint-disable-next-line no-await-in-loop -- the output prints a line at a time.
        await sleep(60);
      }
      await sleep(400);
      said?.classList.add("on");
      await sleep(900);
      step("claude", 2800);
      for (const row of rows) {
        row.classList.add("on");
        // oxlint-disable-next-line no-await-in-loop -- the tree draws a row at a time.
        await sleep(110);
      }
      await sleep(500);
    }
    await glide(reviewIn, 950);
    await sleep(380);
    await press(reviewIn);
    await sleep(200);
  };

  /** The app's side: the review, node by node, to Approve. */
  const reviewing = async () => {
    scene.dataset.scene = "app";
    hover();
    // The flag's answer is written as the cursor reaches it, so it starts unwritten
    if (answer) {
      answer.textContent = "";
    }
    step("app", 21_000);
    app.classList.remove("opening");
    void app.offsetWidth;
    app.classList.add("opening");
    await sleep(700);
    // Pick the first node: its change lights
    await glide(node(2)?.querySelector<HTMLElement>(".nm") ?? null, 850);
    await sleep(450);
    await press(node(2)?.querySelector<HTMLElement>(".nm") ?? null);
    await sleep(800);
    // Review its change: the check draws in, the change folds to its header
    const delay =
      change("delay")?.querySelector<HTMLElement>("[data-check-change]") ??
      null;
    await glide(delay, 800);
    await sleep(450);
    await press(delay);
    await sleep(900);
    // Check the offline node: its one change with it
    const offline = q(review, '[data-check="4"]');
    await glide(offline, 750);
    await sleep(400);
    await press(offline);
    await sleep(800);
    // Fold the node above it, and open it again
    const dot = node(3)?.querySelector<HTMLElement>(".tm") ?? null;
    const fold = () => {
      const row = node(3);
      if (row) {
        toggle(row);
      }
    };
    await glide(dot, 700);
    await sleep(500);
    await press(dot, fold);
    await sleep(1000);
    await press(dot, fold);
    await sleep(600);
    // The code no node explains: its flag, answered, then reviewed
    const log = change("log");
    await glide(log?.querySelector<HTMLElement>("[data-flag]") ?? null, 800);
    await sleep(300);
    await type(answer, answerSaid, 22);
    await sleep(500);
    const check =
      log?.querySelector<HTMLElement>("[data-check-change]") ?? null;
    await glide(check, 700);
    await sleep(350);
    await press(check);
    await sleep(900);
    // Every change reviewed: approve it
    const approve = q(review, "[data-approve]");
    await glide(approve, 900);
    await sleep(500);
    await press(approve);
    await sleep(2400);
  };

  /** Back to the start for the next play: the review as it came, Claude's side to replay. */
  const rewind = async () => {
    hover();
    stage.toggleAttribute("data-rewind", true);
    await sleep(320);
    reset();
    if (node(3)?.getAttribute("aria-expanded") === "false") {
      const row = node(3);
      if (row) {
        toggle(row);
      }
    }
    // Claude's side cleared while it is behind, to play again from its command
    claude.toggleAttribute("data-hide", true);
    for (const each of [...printed, ...rows]) {
      each.classList.remove("on");
    }
    said?.classList.remove("on");
    if (command) {
      command.textContent = "";
    }
    for (const pane of review.querySelectorAll<HTMLElement>(
      ".rv-code, .rv-flow, .rv-body"
    )) {
      pane.scrollTop = 0;
    }
    stage.toggleAttribute("data-rewind", false);
  };

  const run = async () => {
    stage.toggleAttribute("data-live", true);
    const box = scene.getBoundingClientRect();
    place(box.width * 0.62, box.height + 24);
    for (let first = true; ; first = false) {
      if (!first) {
        // oxlint-disable-next-line no-await-in-loop -- each play waits for the last.
        await rewind();
      }
      if (shown()) {
        // oxlint-disable-next-line no-await-in-loop -- as above.
        await agent(first);
      }
      // oxlint-disable-next-line no-await-in-loop -- as above.
      await reviewing();
      // oxlint-disable-next-line no-await-in-loop -- as above.
      await glide(app.querySelector<HTMLElement>(".st-wh"), 900);
    }
  };
  sync();
  void run();
};

for (const stage of document.querySelectorAll<HTMLElement>("[data-stage]")) {
  play(stage);
}
