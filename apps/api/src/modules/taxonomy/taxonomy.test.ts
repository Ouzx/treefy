import { describe, expect, it } from "vitest";

import { jsonRequest, request, signInAs } from "../../../test/helpers.ts";

const term = (en: string, tr: string) => ({
  translations: [
    { locale: "en", name: en, slug: en.toLowerCase() },
    { locale: "tr", name: tr, slug: tr.toLowerCase() },
  ],
});

describe("taxonomy", () => {
  it("lets editors create but not delete terms", async () => {
    const { cookie } = await signInAs("editor");
    const created = await jsonRequest(
      "/api/admin/taxonomy/tags",
      "POST",
      term("Hono", "Hono"),
      { cookie }
    );
    const { id } = await created.json<{ id: string }>();
    const removed = await request(`/api/admin/taxonomy/tags/${id}`, {
      headers: { cookie, origin: "http://localhost:4321" },
      method: "DELETE",
    });

    expect(created.status).toBe(201);
    expect(removed.status).toBe(403);
  });

  it("keeps a series with a title per language for the admin", async () => {
    const { cookie } = await signInAs("owner");
    const created = await jsonRequest(
      "/api/admin/taxonomy/series",
      "POST",
      {
        translations: [
          { locale: "en", slug: "in-parts", title: "In parts" },
          { locale: "tr", slug: "bolumler", title: "Bölümler" },
        ],
      },
      { cookie }
    );
    const { id } = await created.json<{ id: string }>();
    const updated = await jsonRequest(
      `/api/admin/taxonomy/series/${id}`,
      "PUT",
      { translations: [{ locale: "en", slug: "renamed", title: "Renamed" }] },
      { cookie }
    );
    const list = await request("/api/admin/taxonomy", { headers: { cookie } });

    expect([created.status, updated.status]).toStrictEqual([201, 204]);
    await expect(list.json()).resolves.toMatchObject({
      series: [
        {
          id,
          translations: [{ locale: "en", slug: "renamed", title: "Renamed" }],
        },
      ],
    });
  });
});

describe("taxonomy RBAC", () => {
  it("forbids viewers from creating terms", async () => {
    const { cookie } = await signInAs("viewer");

    const category = await jsonRequest(
      "/api/admin/taxonomy/categories",
      "POST",
      { ...term("Nope", "Hayir"), position: 0 },
      { cookie }
    );
    const tag = await jsonRequest(
      "/api/admin/taxonomy/tags",
      "POST",
      term("Nope", "Hayir"),
      { cookie }
    );

    expect([category.status, tag.status]).toStrictEqual([403, 403]);
  });
});
