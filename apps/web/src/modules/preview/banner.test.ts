import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { banner, policy } from "./banner.ts";

const sha256 = (text: string) =>
  `'sha256-${createHash("sha256").update(text).digest("base64")}'`;

/** A policy as the API sends one with a snapshot (apps/api/src/modules/preview/preview.service.ts#policy). */
const SNAPSHOT =
  "default-src 'none'; script-src 'sha256-data=' 'sha256-app='; style-src 'sha256-sheet='; style-src-attr 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** What a tag holds, as the browser hashes it. */
const inside = (html: string, tag: string) =>
  new RegExp(`<${tag}>([\\s\\S]*)</${tag}>`, "u").exec(html)?.[1] ?? "";

describe(policy, () => {
  it("lets in the banner's stylesheet and script by the hashes of what the page holds, beside the page's own", async () => {
    const { body, head } = banner("en");

    await expect(policy(SNAPSHOT)).resolves.toBe(
      SNAPSHOT.replace(
        "'sha256-app='",
        `'sha256-app=' ${sha256(inside(body, "script"))}`
      ).replace(
        "'sha256-sheet='",
        `'sha256-sheet=' ${sha256(inside(head, "style"))}`
      )
    );
  });

  it("puts the hashes in place of 'none' when the page has no script or stylesheet of its own", async () => {
    await expect(
      policy(
        "default-src 'none'; script-src 'none'; style-src 'none'; frame-ancestors 'none'"
      )
    ).resolves.toMatch(
      /^default-src 'none'; script-src 'sha256-[^' ]+'; style-src 'sha256-[^' ]+'; frame-ancestors 'none'$/u
    );
  });
});

describe(banner, () => {
  it("says it's a demo on a sample repo and links to the downloads, with nothing inline the policy refuses", () => {
    const { body, head } = banner("en");

    expect(body).toContain("A demo on a sample repo.");
    expect(body).toContain('<a href="/#download">');
    expect(body).not.toMatch(/\sstyle=|\son[a-z]+=/u);
    expect(body.match(/<script>/gu)).toHaveLength(1);
    expect(head.match(/<style>/gu)).toHaveLength(1);
  });
});
