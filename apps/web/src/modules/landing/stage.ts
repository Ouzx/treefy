import { toggle } from "@/shared/tree/fold.ts";

/**
 * The hero's stage (Stage.astro), played by a drawn cursor: it glides to a control, hovers it as a pointer would, and presses it:
 * Open in treefy, then, on the app's Draw page, a node's dot to fold it and open it again, and a row to highlight it. The visitor's
 * own presses never reach it. Time runs only while the stage is in view and the tab is shown. The steps below it are the visitor's:
 * a press stops the play where it is and goes on from that step's start, back or forward, the loop playing on from there. With
 * less motion asked for, it holds one still frame, the app in front with a row highlighted, and a step shows its window.
 */
type Phase = "agent" | "claude" | "app";
/** Thrown through a play when the visitor picks a step: it ends where it is, and the loop starts again from that step. */
const JUMP = new Error("jump");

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
  const drawn = stage.querySelector<HTMLElement>("[data-body] .ftree");
  const cursor = stage.querySelector<HTMLElement>("[data-cursor]");
  const ring = stage.querySelector<HTMLElement>("[data-press]");
  if (!(scene && app && claude && drawn && cursor && ring)) {
    return;
  }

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

  const node = (id: number) => q(drawn, `.grp[data-node="${id}"]`);
  /** Highlights a row, as a press on it does in the app; none, no row. */
  const pick = (id?: number) => {
    for (const row of drawn.querySelectorAll<HTMLElement>(".grp")) {
      row.classList.toggle("sel", row.dataset.node === String(id));
    }
  };

  // The steps below the stage: the one playing lit, its bar filling over about as long as it plays
  const steps = [...stage.querySelectorAll<HTMLElement>("[data-step]")];
  const step = (name: Phase, ms: number) => {
    stage.style.setProperty("--dur", `${ms}ms`);
    for (const each of steps) {
      each.classList.remove("on");
    }
    // A frame's layout between, so a step picked again fills its bar from the start
    void stage.offsetWidth;
    for (const each of steps) {
      each.classList.toggle("on", each.dataset.step === name);
    }
  };

  /** The one still frame: the app in front, the row the change rewrote highlighted, as a visitor would leave it. */
  const still = () => {
    scene.dataset.scene = "app";
    pick(2);
  };
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    still();
    for (const each of steps) {
      each.addEventListener("click", () => {
        const phase = each.dataset.step as Phase;
        scene.dataset.scene = phase === "app" ? "app" : "claude";
        step(phase, 0);
      });
    }
    return;
  }

  // The clock: it runs while the stage is in view and its tab is shown; a step pressed ends the play in hand (JUMP)
  let seen = false;
  let playing = false;
  let asked: Phase | undefined;
  let wake: (() => void) | undefined;
  const jumped = () => {
    if (asked) {
      throw JUMP;
    }
  };
  const sync = () => {
    playing = seen && !document.hidden;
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
      jumped();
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
  stage.querySelector(".st-steps")?.addEventListener("click", (event) => {
    const picked = (event.target as Element).closest<HTMLElement>(
      "[data-step]"
    );
    if (picked) {
      asked = picked.dataset.step as Phase;
      wake?.();
      wake = undefined;
    }
  });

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
  /** Moves the pointer onto a target, along a slight arc, as a hand would, following it if it moves; then rests on it. */
  const glide = async (target: HTMLElement | null, ms = 800) => {
    if (!target) {
      return;
    }
    hover();
    const from = { ...at };
    let gone = 0;
    while (gone < ms) {
      // oxlint-disable-next-line no-await-in-loop -- the pointer moves a frame at a time.
      await resumed();
      const t = performance.now();
      // oxlint-disable-next-line no-await-in-loop -- as above.
      await frame();
      jumped();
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
    // A step pressed meanwhile ends the play here (JUMP): the control comes back up all the same
    try {
      await sleep(110);
    } finally {
      target.classList.remove("is-press");
    }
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

  const openIn = q(claude, "[data-open-in]");
  const command = q(claude, "[data-cmd]");
  const commandSaid = command?.textContent ?? "";
  const printed = [
    ...claude.querySelectorAll<HTMLElement>("[data-out] > span"),
  ];
  const said = q(claude, "[data-said]");
  const rows = [...claude.querySelectorAll<HTMLElement>(".rp-row")];

  /**
   * Claude's side: it runs treefy review and says what it did (agent), and its tree draws in (claude); the pointer presses Open in
   * treefy. The first play starts with the tree drawn.
   */
  const agent = async (phase: Phase, first: boolean) => {
    scene.dataset.scene = "claude";
    if (first) {
      step("claude", 2000);
      await sleep(700);
    } else {
      if (phase === "agent") {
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
      }
      step("claude", 2800);
      for (const row of rows) {
        row.classList.add("on");
        // oxlint-disable-next-line no-await-in-loop -- the tree draws a row at a time.
        await sleep(110);
      }
      await sleep(500);
    }
    await glide(openIn, 950);
    await sleep(380);
    await press(openIn);
    await sleep(200);
  };

  /** The app's side, its Draw page: the tree whole; the pointer folds a node and opens it again, then highlights a row. */
  const reading = async () => {
    scene.dataset.scene = "app";
    hover();
    step("app", 9000);
    app.classList.remove("opening");
    void app.offsetWidth;
    app.classList.add("opening");
    await sleep(900);
    // Fold the node with a child under it, and open it again
    const dot = node(3)?.querySelector<HTMLElement>(".tm") ?? null;
    const fold = () => {
      const row = node(3);
      if (row) {
        toggle(row);
      }
    };
    await glide(dot, 850);
    await sleep(500);
    await press(dot, fold);
    await sleep(1100);
    await press(dot, fold);
    await sleep(700);
    // Highlight the row the change rewrote
    const name = node(2)?.querySelector<HTMLElement>(".nm") ?? null;
    await glide(name, 800);
    await sleep(400);
    await press(name, () => pick(2));
    await sleep(2600);
  };

  /**
   * The scene as a step starts: the Draw page as it came, and Claude's side from its command (agent), with its tree to draw
   * (claude), or whole, behind the app (app).
   */
  const lay = (phase: Phase) => {
    hover();
    pick();
    if (node(3)?.getAttribute("aria-expanded") === "false") {
      const row = node(3);
      if (row) {
        toggle(row);
      }
    }
    claude.toggleAttribute("data-hide", phase !== "app");
    if (command) {
      command.textContent = phase === "agent" ? "" : commandSaid;
    }
    for (const line of printed) {
      line.classList.toggle("on", phase !== "agent");
    }
    said?.classList.toggle("on", phase !== "agent");
    for (const row of rows) {
      row.classList.remove("on");
    }
  };

  const run = async () => {
    stage.toggleAttribute("data-live", true);
    const box = scene.getBoundingClientRect();
    place(box.width * 0.62, box.height + 24);
    let from: Phase = "claude";
    let first = true;
    for (;;) {
      try {
        if (!first) {
          // Between plays the page fades out, is put back as it came, and fades in
          stage.toggleAttribute("data-rewind", true);
          // oxlint-disable-next-line no-await-in-loop -- each play waits for the last.
          await sleep(320);
          lay(from);
          stage.toggleAttribute("data-rewind", false);
        }
        if (from !== "app") {
          // oxlint-disable-next-line no-await-in-loop -- as above.
          await agent(from, first);
        }
        first = false;
        // oxlint-disable-next-line no-await-in-loop -- as above.
        await reading();
        // oxlint-disable-next-line no-await-in-loop -- as above.
        await glide(app.querySelector<HTMLElement>(".st-wh"), 900);
        from = "agent";
      } catch (error) {
        if (error !== JUMP) {
          throw error;
        }
        from = asked ?? "agent";
        asked = undefined;
        first = false;
        stage.toggleAttribute("data-rewind", false);
      }
    }
  };
  sync();
  void run();
};

for (const stage of document.querySelectorAll<HTMLElement>("[data-stage]")) {
  play(stage);
}
