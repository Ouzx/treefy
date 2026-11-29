import {
  createExecutionContext,
  createMessageBatch,
  getQueueResult,
} from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { jsonRequest, request } from "../../../test/helpers.ts";
import { queue } from "../../queue.ts";
import { isUpload, policy } from "./preview.service.ts";

const sha256 = async (text: string) =>
  `'sha256-${new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))
  ).toBase64()}'`;

/** A snapshot as `apps/local/snapshot.ts` writes one: a stylesheet, the data, then the app, each inline. */
const PAGE =
  '<!doctype html><html><head><style>body{margin:0}</style><script>window.TREEFY_SNAPSHOT = {"a":"\\u003c/script>"}</script>' +
  '<script type="module" crossorigin>document.body.dataset.x = "\\x3C/script>";</script></head><body></body></html>';

describe("preview pages", () => {
  it("serves a known sample with its own policy, cached for every visitor under one tag", async () => {
    await env.MEDIA.put("previews/sample.html", PAGE);

    const response = await request("/api/previews/sample?locale=en");

    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe(PAGE);
    expect({
      cache: response.headers.get("cache-control"),
      csp: response.headers.get("treefy-preview-csp"),
      tag: response.headers.get("cache-tag"),
      type: response.headers.get("content-type"),
    }).toStrictEqual({
      cache:
        "public, max-age=60, s-maxage=86400, stale-while-revalidate=604800",
      csp: await policy(PAGE),
      tag: "previews",
      type: "text/html; charset=UTF-8",
    });
  });

  it("answers 404 for a sample never uploaded, and 422 for a name that isn't one", async () => {
    const missing = await request("/api/previews/nothing-here?locale=en");
    const bad = await request("/api/previews/Not_A_Name?locale=en");

    expect(missing.status).toBe(404);
    expect(missing.headers.get("cache-control")).toBe("private, no-store");
    expect(bad.status).toBe(422);
  });

  it("allows exactly the page's inline scripts and stylesheets, and nothing else", async () => {
    const csp = await policy(PAGE.replace("{margin:0}", "{margin:0}\r\n"));

    expect(csp).toMatch(/^default-src 'none'; .*frame-ancestors 'none'$/u);
    expect(csp).toContain(`style-src ${await sha256("body{margin:0}\n")};`);
    expect(csp).toContain(
      `script-src ${await sha256('window.TREEFY_SNAPSHOT = {"a":"\\u003c/script>"}')} ${await sha256('document.body.dataset.x = "\\x3C/script>";')};`
    );
    expect(csp).not.toMatch(/script-src[^;]*unsafe/u);
    await expect(policy("<p>no scripts</p>")).resolves.toContain(
      "script-src 'none'"
    );
  });

  it("lets in no font host: the app's fonts come inside the page, as data", async () => {
    const csp = await policy(PAGE);

    expect(csp).toContain("font-src data:;");
    expect(csp).not.toMatch(/https?:/u);
  });

  it("reads a script of tens of megabytes (a big repo's snapshot) without running out of stack", async () => {
    const body = `😀${"x".repeat(16_000_000)}`;

    await expect(
      policy(`<p></p><script>${body}</script><style>a{}</style>`)
    ).resolves.toContain(`script-src ${await sha256(body)};`);
  });
});

describe("preview opens", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("counts an open as the web Worker sends it, the sample's name only, and never a bot's", async () => {
    const write = vi.spyOn(env.ANALYTICS, "writeDataPoint");
    const open = {
      detail: "hyper-sync",
      name: "preview_open",
      path: "/try/hyper-sync",
      type: "event",
    };

    const human = await jsonRequest("/api/track", "POST", open, {
      "user-agent": "Mozilla/5.0 Firefox/140.0",
    });
    const bot = await jsonRequest("/api/track", "POST", open, {
      "user-agent": "Googlebot/2.1",
    });

    expect([human.status, bot.status]).toStrictEqual([204, 204]);
    expect(
      write.mock.calls.map((call) => call[0]?.blobs?.slice(0, 4))
    ).toStrictEqual([
      ["event", "/try/hyper-sync", "preview_open", "hyper-sync"],
    ]);
  });
});

const note = (key: string) => ({
  action: "PutObject",
  bucket: "treefy-media",
  object: { key },
});

describe("preview uploads", () => {
  it("knows the bucket's note of a snapshot from a job and from another object's note", () => {
    expect(isUpload(note("previews/sample.html"))).toBeTruthy();
    expect(isUpload(note("media/x.png"))).toBeFalsy();
    expect(
      isUpload({ messageId: "x", type: "contact.notify-owner" })
    ).toBeFalsy();
  });

  // The local runtime has no Workers Cache, so the purge itself is checked live (docs/operations.md).
  it("acknowledges the bucket's note of a snapshot uploaded, and leaves other keys to the jobs", async () => {
    const batch = createMessageBatch("treefy-jobs", [
      {
        attempts: 1,
        body: {
          account: "a",
          action: "PutObject",
          bucket: "treefy-media",
          eventTime: new Date().toISOString(),
          object: { eTag: "e", key: "previews/sample.html", size: 1 },
        },
        id: "1",
        timestamp: new Date(),
      },
      {
        attempts: 1,
        body: {
          action: "PutObject",
          bucket: "treefy-media",
          object: { key: "media/x.png" },
        },
        id: "2",
        timestamp: new Date(),
      },
    ]);
    const context = createExecutionContext();

    await queue(batch, env, context);
    const result = await getQueueResult(batch, context);

    // The second is no job either, so it is discarded as malformed: acknowledged, never retried.
    expect(result.explicitAcks).toStrictEqual(["1", "2"]);
    expect(result.retryMessages).toStrictEqual([]);
  });
});
