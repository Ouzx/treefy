import {
  createExecutionContext,
  createScheduledController,
} from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { jsonRequest, request, signInAs } from "../../../test/helpers.ts";
import { CRON, scheduled } from "../../scheduled.ts";
import { rollup } from "./stats.service.ts";

/** A fresh SQL API response per call: a Response body can only be read once. */
const analyticsResponse = () =>
  Promise.resolve(
    Response.json({ data: [{ path: "/en", views: "42", visitors: "17" }] })
  );

const vitalsResponse = () =>
  Promise.resolve(
    Response.json({ data: [{ name: "LCP", p75: "1800.5", samples: "9" }] })
  );

const deniedResponse = () =>
  Promise.resolve(new Response("denied", { status: 403 }));

const runCron = async (cron: string, at: Date) => {
  const controller = createScheduledController({
    cron,
    scheduledTime: at.getTime(),
  });
  await scheduled(controller, env, createExecutionContext());
};

describe("tracking beacon", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("records page views from real browsers and ignores bots", async () => {
    const write = vi.spyOn(env.ANALYTICS, "writeDataPoint");
    const event = {
      locale: "en",
      path: "/en/blog",
      referrer: "https://news.ycombinator.com/item?id=1",
      type: "pageview",
    };

    const human = await jsonRequest("/api/track", "POST", event, {
      "user-agent": "Mozilla/5.0 Firefox/140.0",
    });
    const bot = await jsonRequest("/api/track", "POST", event, {
      "user-agent": "Googlebot/2.1",
    });

    expect([human.status, bot.status]).toStrictEqual([204, 204]);
    expect(write).toHaveBeenCalledOnce();
    expect(write.mock.calls[0]?.[0]?.blobs?.slice(0, 4)).toStrictEqual([
      "pageview",
      "/en/blog",
      "en",
      "news.ycombinator.com",
    ]);
  });
});

describe("named clicks", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("records a link to the repo and a copied command, and refuses other names", async () => {
    const write = vi.spyOn(env.ANALYTICS, "writeDataPoint");
    const browser = { "user-agent": "Mozilla/5.0 Firefox/140.0" };

    const repo = await jsonRequest(
      "/api/track",
      "POST",
      { detail: "header", name: "repo", path: "/", type: "event" },
      browser
    );
    const copy = await jsonRequest(
      "/api/track",
      "POST",
      { detail: "install", name: "copy_command", path: "/", type: "event" },
      browser
    );
    // A browser can't claim a download: only the API counts those, as it redirects.
    const forged = await jsonRequest(
      "/api/track",
      "POST",
      {
        detail: "desktop/linux/x64",
        name: "download",
        path: "/",
        type: "event",
      },
      browser
    );

    expect([repo.status, copy.status, forged.status]).toStrictEqual([
      204, 204, 422,
    ]);
    expect(
      write.mock.calls.map((call) => call[0]?.blobs?.slice(0, 4))
    ).toStrictEqual([
      ["event", "/", "repo", "header"],
      ["event", "/", "copy_command", "install"],
    ]);
  });
});

describe("downloads", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("counts a release file, then redirects to it on the latest release", async () => {
    const write = vi.spyOn(env.ANALYTICS, "writeDataPoint");

    const response = await request("/api/dl/cli/macos/arm64", {
      headers: { "user-agent": "Mozilla/5.0 Safari/18.0" },
      redirect: "manual",
    });

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "https://github.com/Ouzx/treefy/releases/latest/download/treefy-cli-macos-arm64"
    );
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(write.mock.calls[0]?.[0]?.blobs?.slice(0, 4)).toStrictEqual([
      "event",
      "/dl/cli/macos/arm64",
      "download",
      "cli/macos/arm64",
    ]);
  });

  it("counts the install script, and a bot's not at all", async () => {
    const write = vi.spyOn(env.ANALYTICS, "writeDataPoint");

    const curl = await request("/api/dl/install", {
      headers: { "user-agent": "curl/8.9.1" },
      redirect: "manual",
    });
    const bot = await request("/api/dl/install", {
      headers: { "user-agent": "Slackbot-LinkExpanding 1.0" },
      redirect: "manual",
    });

    expect([curl.status, bot.status]).toStrictEqual([302, 302]);
    expect(curl.headers.get("location")).toBe(
      "https://github.com/Ouzx/treefy/releases/latest/download/install.sh"
    );
    expect(write).toHaveBeenCalledOnce();
    expect(write.mock.calls[0]?.[0]?.blobs?.slice(2, 4)).toStrictEqual([
      "download",
      "install",
    ]);
  });

  it("counts the Windows install script as its own, then redirects to it on the latest release", async () => {
    const write = vi.spyOn(env.ANALYTICS, "writeDataPoint");

    const powershell = await request("/api/dl/install-ps1", {
      headers: {
        "user-agent":
          "Mozilla/5.0 (Windows NT 10.0; Microsoft Windows 10.0.26100; en-US) PowerShell/7.5.4",
      },
      redirect: "manual",
    });
    const unknown = await request("/api/dl/install-bat", {
      redirect: "manual",
    });

    expect([powershell.status, unknown.status]).toStrictEqual([302, 422]);
    expect(powershell.headers.get("location")).toBe(
      "https://github.com/Ouzx/treefy/releases/latest/download/install.ps1"
    );
    expect(powershell.headers.get("cache-control")).toBe("private, no-store");
    expect(write).toHaveBeenCalledOnce();
    expect(write.mock.calls[0]?.[0]?.blobs?.slice(0, 4)).toStrictEqual([
      "event",
      "/install.ps1",
      "download",
      "install-ps1",
    ]);
  });

  it("answers 404 for a build that doesn't exist and 422 for a made-up one, the desktop app's since it was dropped", async () => {
    const write = vi.spyOn(env.ANALYTICS, "writeDataPoint");

    const missing = await request("/api/dl/cli/windows/arm64", {
      redirect: "manual",
    });
    const unknown = await request("/api/dl/cli/plan9/x64", {
      redirect: "manual",
    });
    const desktop = await request("/api/dl/desktop/macos/arm64", {
      redirect: "manual",
    });

    expect([missing.status, unknown.status, desktop.status]).toStrictEqual([
      404, 422, 422,
    ]);
    expect(write).not.toHaveBeenCalled();
  });

  it("lists the clicks, downloads and countries for the stats page", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const sql = await new Request(input, init).text();
      return Response.json({
        data: sql.includes("blob1 = 'event'")
          ? [{ count: "3", detail: "desktop/linux/x64", name: "download" }]
          : [{ country: "TR", views: "12" }],
      });
    });
    const { cookie } = await signInAs("viewer");

    const signedOut = await request("/api/admin/stats/events?days=30");
    const response = await request("/api/admin/stats/events?days=30", {
      headers: { cookie },
    });

    expect(signedOut.status).toBe(401);
    await expect(response.json()).resolves.toStrictEqual({
      countries: [{ country: "TR", views: 12 }],
      events: [{ count: 3, detail: "desktop/linux/x64", name: "download" }],
    });
  });
});

describe("daily rollup", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("is idempotent and feeds the dashboard overview", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(analyticsResponse);
    const day = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

    await rollup(day);
    await rollup(day);
    const { cookie } = await signInAs("viewer");
    const overview = await request("/api/admin/stats?days=7", {
      headers: { cookie },
    });

    await expect(overview.json()).resolves.toMatchObject({
      topPaths: [{ path: "/en", views: 42 }],
      totals: { views: 42, visitors: 17 },
    });
  });
});

describe("the cron", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rolls up yesterday on the 00:15 UTC tick only", async () => {
    const upstream = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(analyticsResponse);

    await runCron(CRON, new Date("2026-03-02T00:10:00Z"));
    expect(upstream).not.toHaveBeenCalled();

    await runCron(CRON, new Date("2026-03-02T00:15:00Z"));
    const { results } = await env.DB.prepare(
      "SELECT views FROM daily_stat WHERE day = ?"
    )
      .bind("2026-03-01")
      .all<{ views: number }>();

    expect(upstream).toHaveBeenCalledOnce();
    expect(results).toStrictEqual([{ views: 42 }]);
  });
});

describe("daily rollup at scale", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("stores days with more paths than D1 binds in one statement", async () => {
    // D1 allows 100 bound parameters per statement; each row binds four.
    const data = Array.from({ length: 60 }, (_, index) => ({
      path: `/en/blog/post-${index}`,
      views: "1",
      visitors: "1",
    }));
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ data }));
    const day = new Date(Date.now() - 2 * 86_400_000)
      .toISOString()
      .slice(0, 10);

    await expect(rollup(day)).resolves.toBe(60);
    const { results } = await env.DB.prepare(
      "SELECT count(*) AS rows FROM daily_stat WHERE day = ?"
    )
      .bind(day)
      .all<{ rows: number }>();

    expect(results[0]?.rows).toBe(60);
  });
});

describe("web vitals without or with analytics credentials", () => {
  const configuredToken = env.ANALYTICS_API_TOKEN;

  afterEach(() => {
    env.ANALYTICS_API_TOKEN = configuredToken;
    vi.restoreAllMocks();
  });

  it("returns an empty list, without calling upstream, when not configured", async () => {
    env.ANALYTICS_API_TOKEN = "";
    const upstream = vi.spyOn(globalThis, "fetch");
    const { cookie } = await signInAs("viewer");

    const response = await request("/api/admin/stats/vitals?days=30", {
      headers: { cookie },
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual([]);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("skips the daily rollup cleanly when not configured", async () => {
    env.ANALYTICS_API_TOKEN = "  ";
    const upstream = vi.spyOn(globalThis, "fetch");

    await expect(rollup("2026-01-01")).resolves.toBe(0);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("serves p75 values when configured", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(vitalsResponse);
    const { cookie } = await signInAs("viewer");

    const response = await request("/api/admin/stats/vitals?days=30", {
      headers: { cookie },
    });

    await expect(response.json()).resolves.toStrictEqual([
      { name: "LCP", p75: 1800.5, samples: 9 },
    ]);
  });

  it("surfaces a real upstream failure as a problem response", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(deniedResponse);
    const { cookie } = await signInAs("viewer");

    const response = await request("/api/admin/stats/vitals?days=30", {
      headers: { cookie },
    });

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toMatchObject({
      code: "upstream_unavailable",
    });
  });
});

describe("scheduled publishing", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("publishes posts whose schedule has passed", async () => {
    const { cookie } = await signInAs("owner");
    const scheduledAt = new Date(Date.now() + 60_000);
    await jsonRequest(
      "/api/admin/posts",
      "POST",
      {
        scheduledAt: scheduledAt.toISOString(),
        status: "scheduled",
        translations: [
          {
            content: {
              content: [
                {
                  content: [{ text: "Soon", type: "text" }],
                  type: "paragraph",
                },
              ],
              type: "doc",
            },
            locale: "en",
            slug: "from-the-future",
            summary: "S",
            title: "From the future",
          },
        ],
      },
      { cookie }
    );

    // The site has no public post routes: the admin list tells the post's state.
    const posts = async () => {
      const response = await request("/api/admin/posts", {
        headers: { cookie },
      });
      return response.json<{ status: string; publishedAt: string | null }[]>();
    };
    const before = await posts();
    await runCron(CRON, new Date(scheduledAt.getTime() + 1000));
    const after = await posts();

    expect(before).toMatchObject([{ publishedAt: null, status: "scheduled" }]);
    expect(after).toMatchObject([
      { publishedAt: scheduledAt.toISOString(), status: "published" },
    ]);
  });
});
