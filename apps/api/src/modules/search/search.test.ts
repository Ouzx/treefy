import { describe, expect, it } from "vitest";

import {
  getJson,
  jsonRequest,
  request,
  signInAs,
} from "../../../test/helpers.ts";
import { toMatch } from "./search.service.ts";

const paragraph = (text: string) => ({
  content: [{ content: [{ text, type: "text" }], type: "paragraph" }],
  type: "doc" as const,
});

const document = (status: string, slug: string, body: string) => ({
  status,
  translations: [
    {
      content: paragraph(body),
      locale: "en",
      slug,
      summary: `About ${slug}`,
      title: `Notes on ${slug}`,
    },
    {
      content: paragraph(`Türkçe gövde: ${body}`),
      locale: "tr",
      slug: `${slug}-tr`,
      summary: "Özet",
      title: "Şehir notları",
    },
  ],
});

interface Hit {
  kind: string;
  slug: string;
  snippet: { match: boolean; text: string }[];
}

const search = (q: string, locale = "en", page = 1) =>
  getJson<{ items: Hit[]; nextPage: number | null }>(
    `/api/search?q=${encodeURIComponent(q)}&locale=${locale}&page=${page}`
  );

const save = async (
  path: string,
  method: string,
  body: unknown
): Promise<string> => {
  const { cookie } = await signInAs("owner");
  const response = await jsonRequest(path, method, body, { cookie });
  expect(response.status).toBeLessThan(300);
  const { id } = await response.json<{ id: string }>();
  return id;
};

/** The hits of the first page. */
const hits = async (q: string, locale = "en") => {
  const { items } = await search(q, locale);
  return items;
};

describe("search", () => {
  it("finds a post once it is published, with the matched words marked", async () => {
    await save(
      "/api/admin/posts",
      "POST",
      document("published", "edge-cache", "Purging the tiered cache by tag.")
    );

    const page = await search("tiered");

    expect(page.items).toMatchObject([{ kind: "post", slug: "edge-cache" }]);
    expect(page.items[0]?.snippet).toContainEqual({
      match: true,
      text: "tiered",
    });
  });

  it("finds projects too, by a prefix of the last word", async () => {
    await save(
      "/api/admin/projects",
      "POST",
      document("published", "lighthouse", "A measuring instrument.")
    );

    await expect(hits("measur")).resolves.toMatchObject([
      { kind: "project", slug: "lighthouse" },
    ]);
  });

  it("never finds drafts", async () => {
    await save(
      "/api/admin/posts",
      "POST",
      document("draft", "secret-plan", "Unannounced roadmap.")
    );

    await expect(hits("unannounced")).resolves.toStrictEqual([]);
  });

  it("drops a post that is unpublished and finds its new words after an edit", async () => {
    const id = await save(
      "/api/admin/posts",
      "POST",
      document("published", "renamed", "Original words.")
    );
    await save(
      `/api/admin/posts/${id}`,
      "PUT",
      document("published", "renamed", "Rewritten sentences.")
    );

    await expect(hits("original")).resolves.toStrictEqual([]);
    await expect(hits("rewritten")).resolves.toHaveLength(1);

    await save(
      `/api/admin/posts/${id}`,
      "PUT",
      document("draft", "renamed", "Rewritten sentences.")
    );

    await expect(hits("rewritten")).resolves.toStrictEqual([]);
  });

  it("forgets a deleted post", async () => {
    const id = await save(
      "/api/admin/posts",
      "POST",
      document("published", "gone", "Ephemeral thoughts.")
    );
    const { cookie } = await signInAs("owner");
    await jsonRequest(`/api/admin/posts/${id}`, "DELETE", {}, { cookie });

    await expect(hits("ephemeral")).resolves.toStrictEqual([]);
  });

  it("searches one locale, ignoring Turkish diacritics", async () => {
    await save(
      "/api/admin/posts",
      "POST",
      document("published", "cities", "Streets.")
    );

    await expect(hits("sehir", "tr")).resolves.toMatchObject([
      { slug: "cities-tr" },
    ]);
    await expect(hits("sehir", "en")).resolves.toStrictEqual([]);
  });

  it("keeps the query out of FTS5 syntax", async () => {
    expect(toMatch('"tiered" OR cache*')).toBe('"tiered" "OR" "cache"*');
    expect(toMatch("!!")).toBeNull();
    await expect(hits('NEAR(" ))')).resolves.toStrictEqual([]);
  });

  it("rejects a query too short to search and pages past the end", async () => {
    const short = await request("/api/search?q=a&locale=en");

    expect(short.status).toBe(422);
    await expect(search("anything", "en", 2)).resolves.toStrictEqual({
      items: [],
      nextPage: null,
    });
  });
});
