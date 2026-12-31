import { expect, test } from "@playwright/test";

test("a Turkish address moves for good to its English page", async ({
  request,
}) => {
  const response = await request.get("/tr", { maxRedirects: 0 });
  expect(response.status()).toBe(301);
  expect(response.headers().location).toBe("/");
});

test("unknown pages answer 404, with the address as a node no one explains", async ({
  page,
}) => {
  const response = await page.goto("/this-page-does-not-exist");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(
    page.getByRole("treeitem", { name: /this-page-does-not-exist/u })
  ).toBeVisible();
});

test("the blog, the portfolio and the contact page are gone", async ({
  request,
}) => {
  for (const path of ["/blog", "/portfolio", "/contact", "/rss.xml"]) {
    // oxlint-disable-next-line no-await-in-loop -- one address after another keeps the output readable.
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(404);
  }
});

test("a download is counted on its way to the latest GitHub release", async ({
  request,
}) => {
  const cli = await request.get("/dl/cli/macos/arm64", {
    maxRedirects: 0,
  });
  const install = await request.get("/install.sh", { maxRedirects: 0 });
  const windows = await request.get("/install.ps1", { maxRedirects: 0 });
  const missing = await request.get("/dl/cli/windows/arm64", {
    maxRedirects: 0,
  });

  expect(cli.status()).toBe(302);
  expect(cli.headers().location).toBe(
    "https://github.com/Ouzx/treefy/releases/latest/download/treefy-cli-macos-arm64"
  );
  expect(install.headers().location).toBe(
    "https://github.com/Ouzx/treefy/releases/latest/download/install.sh"
  );
  expect(windows.status()).toBe(302);
  expect(windows.headers().location).toBe(
    "https://github.com/Ouzx/treefy/releases/latest/download/install.ps1"
  );
  expect(missing.status()).toBe(404);
});

test("Try it opens a sample's snapshot, under its own policy, with no console errors", async ({
  page,
}) => {
  // Chromium's note that the site's cross-page transition can't run into a page that doesn't take part in it.
  const problems: string[] = [];
  const keep = (text: string) => {
    if (!text.includes("ViewTransition opt-in disabled")) {
      problems.push(text);
    }
  };
  page.on("console", (message) => {
    if (message.type() === "error") {
      keep(message.text());
    }
  });
  page.on("pageerror", (error) => keep(error.message));
  await page.goto("/#try");
  // The Try section's own links, each opening its sample in a tab of its own
  const samples = page.locator("#try");
  await expect(samples.getByRole("link")).toHaveCount(3);
  await expect(
    samples.getByRole("link", { name: /treefy itself/u })
  ).toHaveAttribute("href", "/try/treefy");
  const hyperSync = samples.getByRole("link", { name: /hyper-sync/u });
  await expect(hyperSync).toHaveAttribute("target", "_blank");

  const [response, preview] = await Promise.all([
    page
      .context()
      .waitForEvent("response", (each) =>
        each.url().endsWith("/try/hyper-sync")
      ),
    page.waitForEvent("popup"),
    hyperSync.click(),
  ]);
  preview.on("pageerror", (error) => keep(error.message));

  const headers = response.headers();
  expect(response.status()).toBe(200);
  // The page's two scripts and its stylesheet, and the banner's script and stylesheet, by their hashes.
  expect(headers["content-security-policy"]).toMatch(
    /^default-src 'none'; script-src(?: 'sha256-[^']+'){3}; style-src(?: 'sha256-[^']+'){2}; /u
  );
  expect(headers["cache-control"]).toBe("private, max-age=60");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["treefy-preview-csp"]).toBeUndefined();
  // Its own scripts ran: the policy allows exactly them.
  await expect(preview.locator("body")).toHaveAttribute("data-ready", "yes");
  expect(problems).toEqual([]);
});

test("the hero's Try opens the samples' page, /try, in a new tab", async ({
  page,
}) => {
  await page.goto("/");
  const [preview] = await Promise.all([
    page.waitForEvent("popup"),
    page
      .locator(".hero")
      .getByRole("link", { name: /Try treefy/u })
      .click(),
  ]);
  await expect(preview).toHaveURL(/\/try$/u);
  await expect(preview.locator("body")).toHaveAttribute("data-ready", "yes");
  await expect(page).toHaveURL(/\/$/u);
});

test("a preview opens under a banner that says it's a demo, closed for the rest of the session", async ({
  page,
}) => {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      problems.push(message.text());
    }
  });
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto("/try/hyper-sync");
  const banner = page.getByRole("complementary", { name: "About this demo" });

  await expect(banner).toContainText("A demo on sample repos.");
  await expect(
    banner.getByRole("link", { name: /Install treefy/u })
  ).toHaveAttribute("href", "/#download");
  // However far the page scrolls: a sticky one left with the body, a window tall, and the page showed through where it was
  await page.evaluate(() => {
    const tall = document.createElement("div");
    tall.style.height = "400vh";
    document.body.append(tall);
    scrollTo(0, document.documentElement.scrollHeight);
  });
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(1000);
  const box = await banner.boundingBox();
  expect(box?.y).toBe(0);
  // Under the policy, its script runs beside the page's own.
  await expect(page.locator("body")).toHaveAttribute("data-ready", "yes");
  await banner.getByRole("button", { name: "Close" }).click();
  await expect(banner).toBeHidden();

  await page.reload();
  await expect(page.locator("body")).toHaveAttribute("data-ready", "yes");
  await expect(banner).toBeHidden();
  expect(problems).toEqual([]);
});

test("a sample that was never uploaded is the site's 404", async ({
  request,
}) => {
  for (const path of ["/try/nothing-here", "/try/..%2Fadmin"]) {
    // oxlint-disable-next-line no-await-in-loop -- one address after another keeps the output readable.
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(404);
  }
});

test("the theme is the system's until picked, and the pick is kept", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("html")).not.toHaveAttribute("data-theme");
  const dark = page.getByRole("button", { name: "Dark theme" });
  await dark.click();
  await expect(dark).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(
    page.getByRole("button", { name: "Dark theme" })
  ).toHaveAttribute("aria-pressed", "true");
});

test("checking every change opens Approve", async ({ page }) => {
  await page.goto("/#review");
  // The section's own review: the hero plays the same view by itself, with no buttons to press
  const review = page.locator("#review");
  const approve = review.getByRole("button", { name: "Approve" });
  await expect(approve).toBeDisabled();
  // Every change listed: Picked, the default, hides the code no node explains
  await review.getByRole("button", { exact: true, name: "All" }).click();
  for (const check of await review
    .getByRole("button", { name: /^Mark the change to/u })
    .all()) {
    // oxlint-disable-next-line no-await-in-loop -- one check after another, as a reviewer would.
    await check.click();
  }
  await expect(approve).toBeEnabled();
  await expect(review.getByText("Ready to merge")).toBeVisible();
});

test("the admin sign-in page is reachable without a session", async ({
  page,
}) => {
  await page.goto("/admin");
  await expect(
    page.getByRole("heading", { level: 1, name: "Sign in" })
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Continue with GitHub" })
  ).toBeVisible();
});

for (const path of ["/", "/license", "/this-page-does-not-exist"] as const) {
  test(`${path} loads without console errors or CSP violations`, async ({
    page,
  }) => {
    const problems: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error" && !message.text().includes("404")) {
        problems.push(message.text());
      }
    });
    page.on("pageerror", (error) => problems.push(error.message));

    await page.goto(path);
    await page.waitForLoadState("load");
    expect(problems).toEqual([]);
  });
}
