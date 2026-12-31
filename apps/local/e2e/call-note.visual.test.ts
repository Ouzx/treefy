import { expect } from "@playwright/test";

import { open, rests } from "./open";
import { test } from "./test";

// Your agent's words lie over all the page, in a popover: words picked in them are offered a note there, not under them
for (const how of ["the button", "its key"] as const) {
  test(`words picked in your agent's call take a note, by ${how}, its box in sight by the mark`, async ({
    page,
  }) => {
    page.on("pageerror", (e) => {
      throw e;
    });
    await page.setViewportSize({ width: 1440, height: 800 });
    await open(
      page,
      "#review?entry=branch%3Awt%2Fsteep-alarm&doc=docs%2Fbrew.md&node=0.2",
      "dark",
      undefined,
      undefined,
      false
    );
    const mark = page.locator(".chgpane .lcall > .call").first();
    await mark.waitFor();
    await mark.scrollIntoViewIfNeeded();
    await rests(page);
    await mark.click();
    const words = page.locator(".cpop:popover-open");
    await expect(words).toBeVisible();
    const said = words.locator(".cpop-c b, .cpop-c div > div").last();
    await said.click({ clickCount: 3 });
    const offer = page.locator(".mpop button");
    await expect(offer).toBeVisible();
    // On top of all, where a press lands on it
    expect(
      await offer.evaluate((b) => {
        const r = b.getBoundingClientRect();
        return b.contains(
          document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
        );
      })
    ).toBe(true);
    await (how === "the button" ? offer.click() : page.keyboard.press("KeyF"));
    // The words picked are the agent's alone, none of the offer's
    expect(await page.evaluate(() => String(getSelection()))).not.toContain(
      "Add to session"
    );
    const box = page.locator(".notebox");
    await expect(box).toBeVisible();
    await expect(words).toHaveCount(0);
    await expect(box.locator("textarea")).toBeFocused();
    const [a, b] = [(await box.boundingBox())!, (await mark.boundingBox())!];
    expect(Math.abs(a.y - b.y)).toBeLessThan(260);
    await page.keyboard.type("Tell them");
    await expect(box.locator("textarea")).toHaveValue("Tell them");
  });
}
