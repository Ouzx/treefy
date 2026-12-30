import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { drawn, open } from "./open";
import { test } from "./test";

const DIFF = "#diff?entry=branch%3Awt%2Fsteep-alarm";
const REVIEW =
  "#review?entry=branch%3Awt%2Fsteep-alarm&doc=docs%2Fbrew.md&node=0.2";
const WIZARD = "#wizard?entry=branch%3Awt%2Fsteep-alarm&step=1";
const FILE = "#files?file=src%2Fbrew.ts";

interface Kept {
  id: string;
  text: string;
  kind?: string;
  entry?: string;
  resolved?: string;
  images?: string[];
  at: {
    file?: string;
    lines?: [number, number];
    quote?: string;
    doc?: string;
    node?: string;
  };
}
/** The server's own address and key, from the link it printed (e2e/setup.ts). */
function api(page: Page) {
  const link = new URL(process.env.TREEFY_E2E_URL!);
  const headers = { authorization: `Bearer ${link.searchParams.get("key")}` };
  const at = `${link.origin}/api`;
  const get = async <T>(path: string) =>
    (await (await page.request.get(`${at}${path}`, { headers })).json()) as T;
  return {
    /** Every note in the store. */
    notes: async () => {
      const { sessions } = await get<{ sessions: { id: string }[] }>(
        "/sessions?project=tea-timer"
      );
      const all = await Promise.all(
        sessions.map((s) =>
          get<Kept[]>(`/notes?project=tea-timer&session=${s.id}`)
        )
      );
      return all.flat();
    },
    drop: (id: string) =>
      page.request.delete(`${at}/notes?project=tea-timer&id=${id}`, {
        headers,
      }),
  };
}

const box = (page: Page) => page.locator(".notebox");
const field = (page: Page) => box(page).getByRole("textbox");
const offer = (page: Page) => page.locator(".mpop");
const picked = (page: Page) => page.evaluate(() => getSelection()!.toString());

/** Drags over a line's words with the mouse, as you pick them. */
async function drag(page: Page, words: string, css = ".cl .src, .fl .src") {
  const line = page.locator(css, { hasText: words }).first();
  await line.scrollIntoViewIfNeeded();
  // A card over it still read to its end takes the line from under the mouse, and its own colors, coming late, what's picked in it
  await drawn(page, "main");
  const r = await line.evaluate((el, words) => {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const ts: Text[] = [];
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      ts.push(t as Text);
    }
    const from = el.textContent!.indexOf(words);
    const at = (i: number): [Text, number] => {
      for (const t of ts) {
        if (i <= t.length) {
          return [t, i];
        }
        i -= t.length;
      }
      return [ts.at(-1)!, ts.at(-1)!.length];
    };
    const g = new Range();
    g.setStart(...at(from));
    g.setEnd(...at(from + words.length));
    const b = g.getBoundingClientRect();
    return { x: b.x, y: b.y + b.height / 2, w: b.width };
  }, words);
  await page.mouse.move(r.x + 1, r.y);
  await page.mouse.down();
  await page.mouse.move(r.x + r.w / 2, r.y, { steps: 4 });
  await page.mouse.move(r.x + r.w, r.y, { steps: 4 });
  await page.mouse.up();
  await expect(offer(page)).toBeVisible();
  return r;
}
/** Pastes a picture where the caret is. */
const paste = (page: Page) =>
  page.evaluate(async () => {
    const c = document.createElement("canvas");
    [c.width, c.height] = [200, 120];
    c.getContext("2d")!.fillRect(0, 0, 200, 120);
    const png = await new Promise<Blob>((done) =>
      c.toBlob((b) => done(b!), "image/png")
    );
    const data = new DataTransfer();
    data.items.add(new File([png], "cup.png", { type: "image/png" }));
    document.activeElement!.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      })
    );
  });
/** Where every pane is scrolled. */
const scrolls = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("main *")]
      .filter((x) => x.scrollTop > 0)
      .map((x) => `${x.className} ${x.scrollTop}`)
  );

test.afterEach(async ({ page }) => {
  const { notes, drop } = api(page);
  for (const n of await notes()) {
    await drop(n.id);
  }
});

test.describe("a note written in place", () => {
  for (const [width, height, theme, less] of [
    [390, 844, "light", false],
    [1440, 900, "dark", false],
    [1440, 900, "light", true],
    [2560, 1440, "light", false],
    [2560, 1440, "dark", false],
  ] as const) {
    test(`${width}px, ${theme}${less ? ", less motion" : ""}: words picked, F, a sentence, Enter, and it's in the store; the window shut, the page where it was, the keys the page's again`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      if (less) {
        await page.emulateMedia({ reducedMotion: "reduce" });
      }
      await open(page, DIFF, theme, undefined, undefined, false, {});
      const at = await drag(page, "const SOON = 60;");
      const was = await scrolls(page);
      await page.keyboard.press("f");
      await expect(field(page)).toBeFocused();
      // Whole in the window, right by the words and never over them
      const b = (await box(page).boundingBox())!;
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(width);
      expect(
        Math.min(Math.abs(b.y - at.y), Math.abs(b.y + b.height - at.y))
      ).toBeLessThan(40);
      expect(b.y > at.y + 6 || b.y + b.height < at.y - 6).toBe(true);
      // The words still read as picked, though the field has the caret
      expect(
        await page.evaluate(() =>
          [...CSS.highlights.get("noted")!].map(String).join("")
        )
      ).toBe("const SOON = 60;");
      await page.keyboard.type("Why a minute?");
      await page.keyboard.press("Enter");
      await expect(box(page).getByRole("button")).toHaveText("Sent");
      await expect(field(page)).not.toBeFocused();
      expect(await api(page).notes()).toMatchObject([
        {
          text: "Why a minute?",
          entry: "branch:wt/steep-alarm",
          at: {
            file: "src/timer.ts",
            lines: [2, 2],
            quote: "const SOON = 60;",
          },
        },
      ]);
      expect(await scrolls(page)).toEqual(was);
      await expect(page.locator(".dock")).toHaveCount(0);
      // The page has the keys while it still says so
      await page.keyboard.press("2");
      await expect(page).toHaveURL(/#review/);
      await expect(box(page)).toHaveCount(0);
    });
  }

  test.describe("on a laptop", () => {
    test.use({ viewport: { width: 1440, height: 900 } });

    test("Esc gives the words, the offer and the focus back, and what was written waits there; pressed outside too; sent, it waits no more", async ({
      page,
    }) => {
      await open(page, DIFF);
      const row = page.locator(".tab", { hasText: "Diff" });
      await row.focus();
      await drag(page, "const SOON = 60;");
      await row.focus();
      await offer(page).getByRole("button").click();
      await page.keyboard.type("Why a min");
      await page.keyboard.press("Escape");
      await expect(box(page)).toHaveCount(0);
      expect(await picked(page)).toBe("const SOON = 60;");
      await expect(offer(page)).toBeVisible();
      await expect(row).toBeFocused();
      await page.keyboard.press("f");
      await expect(field(page)).toHaveValue("Why a min");
      // A slip of the hand on the page: only the box closes
      const url = page.url();
      await page.locator(".chg .ch").first().click();
      await expect(box(page)).toHaveCount(0);
      expect(page.url()).toBe(url);
      await expect(offer(page)).toBeVisible();
      // Over a reload, too
      await page.reload();
      await page.locator(".cl .src").first().waitFor();
      await drag(page, "const SOON = 60;");
      await page.keyboard.press("f");
      await expect(field(page)).toHaveValue("Why a min");
      await page.keyboard.press("End");
      await page.keyboard.type("ute?");
      await page.keyboard.press("Enter");
      await expect(box(page)).toHaveCount(0);
      expect((await api(page).notes()).map((n) => n.text)).toEqual([
        "Why a minute?",
      ]);
      await drag(page, "const SOON = 60;");
      await page.keyboard.press("f");
      await expect(field(page)).toHaveValue("");
      // Esc on the box, then Esc on the offer: the words picked are the page's own again
      await page.keyboard.press("Escape");
      await expect(offer(page)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(offer(page)).toHaveCount(0);
    });

    test("an exclamation mark and a space first make it a must-fix, Backspace takes it back; an image pasted goes with it; Shift and Enter is a line", async ({
      page,
    }) => {
      await open(page, DIFF);
      await drag(page, "const SOON = 60;");
      await page.keyboard.press("f");
      const must = box(page).getByRole("button", { name: "Must-fix" });
      await page.keyboard.type("! ");
      await expect(must).toBeVisible();
      await page.keyboard.press("Backspace");
      await expect(must).toHaveCount(0);
      await page.keyboard.type("! One minute");
      await page.keyboard.press("Shift+Enter");
      await page.keyboard.type("is late");
      await expect(field(page)).toHaveValue("One minute\nis late");
      await paste(page);
      await expect(box(page).locator(".nimg img")).toHaveJSProperty(
        "naturalWidth",
        200
      );
      await page.keyboard.press("Enter");
      await expect(box(page)).toHaveCount(0);
      const [n] = await api(page).notes();
      expect(n).toMatchObject({
        text: "One minute\nis late",
        kind: "must-fix",
      });
      expect(n!.images).toHaveLength(1);
    });

    test("a note the server refuses says why in the box, its words there, and goes at the next Enter", async ({
      page,
    }) => {
      await open(page, DIFF);
      await page.route("**/api/notes?*", (route) =>
        route.request().method() === "POST"
          ? route.fulfill({ json: { error: "the disk is full" }, status: 500 })
          : route.continue()
      );
      await drag(page, "const SOON = 60;");
      await page.keyboard.press("f");
      await page.keyboard.type("Why a minute?");
      await page.keyboard.press("Enter");
      await expect(box(page).getByRole("alert")).toHaveText("the disk is full");
      await expect(box(page).locator("[data-send]")).toContainText("Not saved");
      await expect(field(page)).toBeFocused();
      await expect(field(page)).toHaveValue("Why a minute?");
      expect(await api(page).notes()).toEqual([]);
      await page.unroute("**/api/notes?*");
      await page.keyboard.press("Enter");
      await expect(box(page)).toHaveCount(0);
      expect(await api(page).notes()).toHaveLength(1);
    });

    test("near the window's foot it opens over the words, and stays by them as the page scrolls", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 560 });
      await open(page, DIFF);
      const line = page.locator(".cl .src", { hasText: "SOON) * 1000" });
      await line.evaluate((el) => {
        let p = el.parentElement!;
        while (!/auto|scroll/.test(getComputedStyle(p).overflowY)) {
          p = p.parentElement!;
        }
        p.scrollTop += el.getBoundingClientRect().bottom - innerHeight + 4;
      });
      const at = await drag(page, "seconds - SOON");
      await page.keyboard.press("f");
      const above = (await box(page).boundingBox())!;
      expect(above.y + above.height).toBeLessThan(at.y);
      await page.mouse.move(700, 300);
      await page.mouse.wheel(0, 60);
      await page.waitForTimeout(300);
      const moved = (await line.boundingBox())!;
      const b = (await box(page).boundingBox())!;
      expect(Math.abs(b.y + b.height - moved.y)).toBeLessThan(12);
    });

    test("lines dragged by their numbers stay lit while the note on them is written; shift stretches them, the words coming along; Esc lets them go", async ({
      page,
    }) => {
      await open(page, FILE);
      const ln = (n: number) => page.locator(`.fl[data-line="${n}"] .ln`);
      const [a, b] = [
        (await ln(4).boundingBox())!,
        (await ln(6).boundingBox())!,
      ];
      await page.mouse.move(a.x + 5, a.y + 5);
      await page.mouse.down();
      await page.mouse.move(b.x + 5, b.y + 5, { steps: 5 });
      await page.mouse.up();
      const lit = page.locator(".fl.lpick");
      await expect(lit).toHaveCount(3);
      await page.keyboard.type("These three");
      await ln(9).click({ modifiers: ["Shift"] });
      await expect(lit).toHaveCount(6);
      await expect(field(page)).toHaveValue("These three");
      await page.keyboard.press("Enter");
      await expect(box(page)).toHaveCount(0);
      await expect(lit).toHaveCount(0);
      expect(await api(page).notes()).toMatchObject([
        { text: "These three", at: { file: "src/brew.ts", lines: [4, 9] } },
      ]);
      await ln(2).click();
      await expect(lit).toHaveCount(1);
      await page.keyboard.press("Escape");
      await expect(lit).toHaveCount(0);
    });

    test("F with no words picked opens it by what the keys picked, and a note's button by itself; each notes its own place", async ({
      page,
    }) => {
      const near = async (css: string) => {
        const b = (await box(page).boundingBox())!;
        const at = (await page.locator(css).first().boundingBox())!;
        expect(
          Math.min(
            Math.abs(b.y - (at.y + at.height)),
            Math.abs(b.y + b.height - at.y)
          ),
          css
        ).toBeLessThan(12);
      };
      await open(page, DIFF);
      await page.keyboard.press("s");
      await page.waitForTimeout(500);
      await page.keyboard.press("f");
      await expect(field(page)).toBeFocused();
      await near(".chg.sel > .ch");
      await page.keyboard.type("The card");
      await page.keyboard.press("Enter");
      await expect(box(page)).toHaveCount(0);
      await page.keyboard.press("s");
      await page.waitForTimeout(500);
      await page.keyboard.press("f");
      await expect(field(page)).toBeFocused();
      await page.keyboard.type("The next");
      await page.keyboard.press("Enter");
      await expect(box(page)).toHaveCount(0);
      // A button that notes, by itself
      await open(page, WIZARD);
      await page.locator('.wizard [data-keys="note"]').first().click();
      await expect(field(page)).toBeFocused();
      await near('.wizard [data-keys="note"]');
      await page.keyboard.type("The step");
      await page.keyboard.press("Enter");
      await expect(box(page)).toHaveCount(0);
      const all = await api(page).notes();
      expect(all.map((n) => n.text)).toEqual([
        "The card",
        "The next",
        "The step",
      ]);
      expect(new Set(all.map((n) => JSON.stringify(n.at))).size).toBe(3);
      // On nothing: to your agent all the same
      await open(page, "#overview");
      await page.keyboard.press("f");
      await expect(field(page)).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(field(page)).toBeFocused();
      await page.keyboard.type("How is it going?");
      await page.keyboard.press("Enter");
      await expect(box(page)).toHaveCount(0);
      expect((await api(page).notes()).at(-1)).toMatchObject({
        text: "How is it going?",
      });
    });

    test("a right-click notes what's under the pointer there; F4 goes on with the note in the window, its place and words with it", async ({
      page,
    }) => {
      await open(page, REVIEW);
      const line = page
        .locator(".chgpane .cl .src", { hasText: "function remind(tea" })
        .first();
      await line.scrollIntoViewIfNeeded();
      await page.waitForTimeout(200);
      await line.click({ button: "right" });
      await page
        .locator(".mmenu button", { hasText: "Add to the review session" })
        .click();
      await page.keyboard.type("Say how long");
      await page.keyboard.press("F4");
      await expect(box(page)).toHaveCount(0);
      const own = page.locator(".dockc").getByRole("textbox");
      await expect(own).toHaveValue("Say how long");
      await expect(page.locator(".dchip")).toHaveCount(1);
      await own.press("Enter");
      await expect(page.locator(".dnote")).toContainText("Say how long");
      expect(await api(page).notes()).toMatchObject([
        { text: "Say how long", at: { file: "src/notify.ts" } },
      ]);
    });
  });
});

test.describe("a button that asks your agent", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("one press sends, the window shut, and the button says so in place; pressed again it says that, and sends nothing twice; resolved, it asks again", async ({
    page,
  }) => {
    await open(
      page,
      "#wizard?entry=branch%3Awt%2Fbig",
      "dark",
      undefined,
      undefined,
      false
    );
    const ask = page.locator(".wasks button").first();
    const says = ask.getByRole("status");
    await expect(ask).toHaveText("Ask for a tour");
    await ask.click();
    await expect(says).toHaveText("Sent");
    await expect(ask).toHaveText("Asked");
    await ask.click();
    await expect(ask).toHaveText("Already asked");
    await expect(ask).toHaveText("Asked");
    await expect(page.locator(".dock, .toast")).toHaveCount(0);
    const [n, ...more] = await api(page).notes();
    expect(more).toEqual([]);
    expect(n!.text).toContain("treefy tour --write");
    // Resolved, as your agent does when it's done
    await page.keyboard.press("t");
    await page.getByRole("button", { name: "Mark resolved" }).click();
    await page.keyboard.press("Escape");
    await expect(ask).toHaveText("Ask for a tour");
  });

  test("not saved, the button says so, and goes at the next press", async ({
    page,
  }) => {
    await open(page, "#wizard?entry=branch%3Awt%2Fbig");
    await page.route("**/api/notes?*", (route) =>
      route.request().method() === "POST"
        ? route.fulfill({ json: { error: "the disk is full" }, status: 500 })
        : route.continue()
    );
    const ask = page.locator(".wasks button").first();
    await ask.click();
    await expect(ask).toHaveText("Not saved, try again");
    await expect(ask).toHaveAttribute("data-tip", "the disk is full");
    await page.unroute("**/api/notes?*");
    await ask.click();
    await expect(ask.getByRole("status")).toHaveText("Sent");
    expect(await api(page).notes()).toHaveLength(1);
  });
});

test("an ask not saved after you left its page says so where you are", async ({
  page,
}) => {
  await open(page, "#wizard?entry=branch%3Awt%2Fbig");
  await page.route("**/api/notes?*", async (route) => {
    if (route.request().method() !== "POST") {
      return route.continue();
    }
    await new Promise((done) => setTimeout(done, 600));
    return route.fulfill({ json: { error: "the disk is full" }, status: 500 });
  });
  await page.locator(".wasks button").first().click();
  await page.keyboard.press("Digit2");
  await expect(page.locator(".oneread")).toBeVisible();
  await expect(page.locator(".toast")).toContainText(
    "Your ask wasn't saved: the disk is full"
  );
});

test("a note that waits for its picture as another project opens never goes to that one: its words wait where they were written", async ({
  page,
}) => {
  const link = new URL(process.env.TREEFY_E2E_URL!);
  const headers = { authorization: `Bearer ${link.searchParams.get("key")}` };
  await page.request.post(`${link.origin}/api/projects`, {
    headers,
    data: { path: process.env.TREEFY_E2E_TEAPOT },
  });
  await open(page, REVIEW);
  await page.route("**/api/notes/image?*", async (route) => {
    await new Promise((done) => setTimeout(done, 1500));
    await route.continue();
  });
  const sent: string[] = [];
  page.on(
    "request",
    (r) =>
      r.method() === "POST" &&
      /api\/notes\?/.test(r.url()) &&
      sent.push(r.url())
  );
  await page.keyboard.press("KeyF");
  await page.keyboard.type("Is this cup ours?");
  await paste(page);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  for (const key of ["Backquote", "Backquote", "Backquote"]) {
    await page.keyboard.press(key);
  }
  await page.keyboard.type("teapot");
  await page.locator(".palette .pi.on", { hasText: "teapot" }).waitFor();
  await page.keyboard.press("Enter");
  await expect(
    page.locator(".topbar").getByRole("button", { name: "teapot" })
  ).toBeVisible();
  await expect(page.locator(".toast")).toContainText("Your note wasn't saved", {
    timeout: 4000,
  });
  expect(sent).toEqual([]);
});

test("a note's box has the keys till it's gone: pressed at its edge too; the key that opened it, held, writes nothing in it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, REVIEW);
  const row = page.locator(".onerow.sel");
  await expect(row).toContainText("steep");
  for (const key of ["KeyF", "Slash", "KeyT"]) {
    for (let i = 0; i < 6; i++) {
      await page.keyboard.down(key);
      await page.waitForTimeout(i ? 30 : 300);
    }
    await page.keyboard.up(key);
    const at = page.locator(
      ":is(.notebox textarea, .palette input, .dockc textarea)"
    );
    await expect(at, key).toBeFocused();
    await expect(at, key).toHaveValue("");
    // Let go, it's a letter like any other, and held then as well
    await page.keyboard.down("KeyF");
    await page.keyboard.down("KeyF");
    await page.keyboard.up("KeyF");
    await expect(at, key).toHaveValue("ff");
    await at.fill("");
    await page.keyboard.press("Escape");
    await expect(at, key).toHaveCount(0);
  }
  await page.keyboard.press("KeyF");
  const r = (await box(page).boundingBox())!;
  await page.mouse.click(r.x + r.width / 2, r.y + r.height - 2);
  // An R of the page's would approve the change
  await page.keyboard.type("Read it");
  await expect(field(page)).toHaveValue("Read it");
  await expect(page.locator(".toast")).toHaveCount(0);
});

test("changes asked for go on as a must-fix in the session's window, with no word written yet", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, REVIEW);
  await page.keyboard.press("Shift+KeyR");
  await expect(box(page)).toHaveClass(/must/);
  await page.keyboard.press("F4");
  await expect(
    page.locator(".dock .nkinds").getByRole("button", { name: "Must-fix" })
  ).toHaveAttribute("aria-pressed", "true");
  // As it came
  await page.keyboard.press("F4");
  await page.keyboard.press("Shift+KeyR");
});

for (const [name, at, css] of [
  ["Review", `${REVIEW}&file=src%2Ftimer.ts&hunk=0`, ".chg.sel .src"],
  ["the Wizard", WIZARD, ".wmain .chg .src"],
  ["Diff", DIFF, ".chg .src"],
] as const) {
  test(`${name}: a right-click's Peek at the file opens it over the page, at its line, and leaves you on the change`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, at);
    const url = page.url();
    await page.locator(css).nth(3).click({ button: "right" });
    await page.getByRole("button", { name: /^Peek at the file/ }).click();
    await expect(page.locator(".pk .pk-l.hit")).toBeVisible();
    expect(page.url()).toBe(url);
    await page.keyboard.press("Escape");
    await expect(page.locator(".pk")).toHaveCount(0);
  });
}

test.describe("the session's tab at the window's left edge", () => {
  /** Twelve open notes, as the server gives them. */
  const TWELVE = Array.from({ length: 12 }, (_, i) => ({
    id: `n${i}`,
    session: "s",
    text: `Note ${i + 1}`,
    at: {},
    created: "2026-11-30T10:00:00Z",
  }));
  const tab = (page: Page) => page.locator(".edgetab");
  const shown = (page: Page) =>
    tab(page).evaluate((el) => el.getBoundingClientRect().right);

  for (const [width, height] of [
    [390, 844],
    [1440, 900],
    [2560, 1440],
  ] as const) {
    test(`${width}px: its end in sight at rest, with how many notes are open; over no word, scrollbar or minimap on any page`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.route(/\/api\/sessions\?/, (r) =>
        r.fulfill({
          json: {
            active: "s",
            sessions: [{ id: "s", notes: 12, open: 12 }],
          },
        })
      );
      await page.route(/\/api\/notes\?/, (r) =>
        r.request().method() === "GET"
          ? r.fulfill({ json: TWELVE })
          : r.fallback()
      );
      for (const hash of [
        "#overview",
        REVIEW,
        WIZARD,
        DIFF,
        "#prs",
        "#files?entry=branch%3Awt%2Fbig&file=src%2Fbrew.ts",
        "#docs?doc=docs%2Fbrew.md",
      ]) {
        await open(page, hash);
        // Its number stands whole in what shows of it
        await expect(tab(page).locator(".num")).toHaveText("12");
        const own = await tab(page).evaluate((el) => {
          const at = (x: Element) => x.getBoundingClientRect();
          const z = Number(document.documentElement.style.zoom || 1);
          const n = at(el.querySelector(".num")!);
          return {
            end: at(el).right / z,
            from: n.left,
            past: at(el).right - n.right,
          };
        });
        expect(own.end, hash).toBeCloseTo(14, 1);
        expect(own.from, hash).toBeGreaterThanOrEqual(0);
        expect(own.past, hash).toBeGreaterThanOrEqual(0);
        const under = await page.evaluate(() => {
          const t = document.querySelector(".edgetab")!.getBoundingClientRect();
          const out: string[] = [];
          for (const el of document.querySelectorAll<HTMLElement>("main *")) {
            const r = el.getBoundingClientRect();
            // A bar drawn over what it scrolls has no width of its own
            const bar = Math.max(12, el.offsetWidth - el.clientWidth);
            const scrolls =
              el.scrollHeight > el.clientHeight &&
              /auto|scroll/.test(getComputedStyle(el).overflowY);
            const from = el.matches(".minimap")
              ? r.left
              : scrolls
                ? r.right - bar
                : Infinity;
            if (
              from < t.right &&
              r.right > 0 &&
              r.bottom > t.top &&
              r.top < t.bottom &&
              el.checkVisibility()
            ) {
              out.push(`a bar of ${el.className}`);
            }
          }
          const walk = document.createTreeWalker(
            document.querySelector("main")!,
            NodeFilter.SHOW_TEXT
          );
          for (let n = walk.nextNode(); n; n = walk.nextNode()) {
            const r = new Range();
            r.selectNodeContents(n);
            for (const b of r.getClientRects()) {
              if (
                b.width > 0 &&
                b.left < t.right &&
                b.right > 0 &&
                b.bottom > t.top &&
                b.top < t.bottom &&
                n.parentElement!.checkVisibility()
              ) {
                out.push(n.textContent!);
              }
            }
          }
          return out;
        });
        expect(under, hash).toEqual([]);
      }
    });
  }

  test.describe("on a laptop", () => {
    test.use({ viewport: { width: 1440, height: 900 } });

    test("the pointer or the keys slide it out, with how many notes are open and its key; pressed, the window opens there", async ({
      page,
    }) => {
      await open(page, "#overview", "dark", undefined, undefined, false);
      await page.keyboard.press("f");
      await page.keyboard.type("One");
      await page.keyboard.press("Enter");
      await expect(box(page)).toHaveCount(0);
      await page.mouse.move(2, 450, { steps: 3 });
      await expect.poll(() => shown(page)).toBe(64);
      await expect(tab(page)).toHaveText("Notes1");
      await expect(page.locator(".keytip kbd").first()).toHaveText("T");
      await page.mouse.move(700, 450);
      await expect.poll(() => shown(page)).toBe(14);
      await tab(page).evaluate((el) => {
        const all = [
          ...document.querySelectorAll<HTMLElement>("button, summary"),
        ].filter((x) => x.checkVisibility());
        all[all.indexOf(el as HTMLElement) - 1]!.focus();
      });
      await page.keyboard.press("Tab");
      await expect(tab(page)).toBeFocused();
      await expect.poll(() => shown(page)).toBe(64);
      await page.keyboard.press("Enter");
      const win = page.locator(".dock");
      await expect(win).toBeVisible();
      await page.waitForTimeout(500);
      const r = (await win.boundingBox())!;
      expect(r.x).toBe(16);
      expect(Math.abs(r.y + r.height / 2 - 450)).toBeLessThan(2);
      await expect(tab(page)).toHaveCount(0);
      // Sized by its corner, its foot under the pointer
      await page.mouse.move(r.x + r.width - 8, r.y + r.height - 8);
      await page.mouse.down();
      await page.mouse.move(r.x + r.width + 92, r.y + r.height + 32, {
        steps: 4,
      });
      await page.mouse.up();
      const s = (await win.boundingBox())!;
      expect([s.x, s.width - r.width, s.height - r.height]).toEqual([
        16, 100, 80,
      ]);
    });

    test("words dragged over to the edge pass it by", async ({ page }) => {
      await open(page, FILE);
      const r = (await page.locator(".vbody .fl .src").nth(12).boundingBox())!;
      await page.mouse.move(r.x + 200, r.y + 4);
      await page.mouse.down();
      await page.mouse.move(2, 450, { steps: 12 });
      await page.waitForTimeout(500);
      expect(await shown(page)).toBe(14);
      expect((await picked(page)).length).toBeGreaterThan(3);
      await page.mouse.up();
      await expect(page.locator(".dock")).toHaveCount(0);
    });

    test("off in Settings, it's gone, and T, F4 and the box open the window", async ({
      page,
    }) => {
      await open(page, "#overview");
      await page.keyboard.press("p");
      await page.getByRole("tab", { name: "Window" }).click();
      await page
        .locator(".srow", { hasText: "Session tab" })
        .getByRole("switch")
        .click();
      await page.keyboard.press("Escape");
      await expect(tab(page)).toHaveCount(0);
      const win = page.locator(".dock");
      await page.keyboard.press("t");
      await expect(win).toBeVisible();
      await page.keyboard.press("F4");
      await expect(win).toHaveCount(0);
      await page.keyboard.press("Control+Shift+KeyP");
      await page.keyboard.type("Talk to your agent");
      await page.keyboard.press("Enter");
      await expect(win).toBeVisible();
      await expect(box(page)).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(win).toHaveCount(0);
    });
  });
});

test("in the Wizard, whose bar stays over the pane's foot, a long card's strip ends above it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(
    page,
    `#wizard?entry=commit%3A${process.env.TREEFY_E2E_LONG}`,
    "dark",
    undefined,
    undefined,
    false
  );
  const strip = page.locator(".wmain .minimap.on canvas");
  // The step's words head it, then its card
  await page.locator(".wmain").evaluate((el) => (el.scrollTop = 2000));
  await strip.waitFor();
  await page.waitForTimeout(500);
  const foot = (await strip.boundingBox())!;
  const bar = (await page.locator(".wnav").boundingBox())!;
  expect(foot.y + foot.height).toBeLessThanOrEqual(bar.y);
  expect(foot.y + foot.height).toBeGreaterThan(bar.y - 10);
});

test.describe("on a phone, by touch", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test("a tap by the edge opens the window; a line's number a note, whose box stays over the keyboard", async ({
    page,
  }) => {
    await open(page, FILE);
    await page.touchscreen.tap(14, 422);
    await expect(page.locator(".dock")).toBeVisible();
    await page.getByRole("button", { name: "Fold the review" }).tap();
    await expect(page.locator(".dock")).toHaveCount(0);
    const line = page.locator(".vbody .fl .ln").nth(9);
    await line.scrollIntoViewIfNeeded();
    await line.tap();
    await expect(field(page)).toBeFocused();
    // Text of 16 px, which iOS doesn't zoom the page for
    expect(
      await field(page).evaluate((el) =>
        Number(getComputedStyle(el).fontSize.replace("px", ""))
      )
    ).toBeGreaterThanOrEqual(16);
    // The keyboard takes the window's foot, which only the part in sight says
    await page.evaluate(() => {
      Object.defineProperty(visualViewport, "height", { value: 420 });
      visualViewport!.dispatchEvent(new Event("resize"));
    });
    const b = (await box(page).boundingBox())!;
    expect(b.y + b.height).toBeLessThanOrEqual(420);
    expect(b.y).toBeGreaterThanOrEqual(0);
    await page.keyboard.type("By touch");
    await box(page).locator("[data-send]").tap();
    await expect(box(page)).toHaveCount(0);
    expect(await api(page).notes()).toMatchObject([{ text: "By touch" }]);
  });

  test("words picked by the system's own handles, which tell of the selection alone, are offered too", async ({
    page,
  }) => {
    await open(page, FILE);
    await page.locator(".vbody .fl .src").nth(9).tap();
    await page
      .locator(".vbody .fl .src", { hasText: "export" })
      .first()
      .evaluate((el) => getSelection()!.selectAllChildren(el));
    await offer(page).getByRole("button").tap();
    await page.keyboard.type("These");
    await box(page).locator("[data-send]").tap();
    await expect(box(page)).toHaveCount(0);
    const [n] = await api(page).notes();
    expect(n).toMatchObject({ text: "These", at: { file: "src/brew.ts" } });
    expect(n!.at.quote).toContain("export");
  });
});

test("a note on lines the change took out has them, and says they are none of the file's now; no fix is suggested for them", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, DIFF);
  const row = page.locator(".chgpane .cl.del").first();
  const words = (await row.locator(".src").textContent())!;
  const at = (await row.locator(".ln").first().boundingBox())!;
  const sent = page.waitForRequest(
    (r) =>
      r.method() !== "GET" && new URL(r.url()).pathname.startsWith("/api/notes")
  );
  await page.mouse.move(at.x + 4, at.y + at.height / 2);
  await page.mouse.down();
  await page.mouse.up();
  await field(page).fill("Why did this go?");
  await page.keyboard.press("Enter");
  const note = (await sent).postDataJSON() as {
    at: { gone?: true; quote?: string };
  };
  expect(note.at).toMatchObject({ gone: true, quote: words });
  // One on a line that's there names it alone
  const there = page.locator(".chgpane .cl.add").first();
  await there.locator(".ln").last().click();
  await expect(box(page)).toBeVisible();
  await expect(box(page)).not.toContainText("taken out");
});
