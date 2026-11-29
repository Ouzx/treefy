import { describe, expect, it } from "vitest";

import {
  jsonRequest,
  ORIGIN,
  request,
  signInAs,
} from "../../../test/helpers.ts";

const paragraph = (text: string) => ({
  content: [{ content: [{ text, type: "text" }], type: "paragraph" }],
  type: "doc" as const,
});

const postInput = (overrides: Record<string, unknown> = {}) => ({
  status: "published",
  translations: [
    {
      content: paragraph("Edge-first engineering."),
      locale: "en",
      slug: "hello-edge",
      summary: "Why the edge.",
      title: "Hello, edge",
    },
    {
      content: paragraph("Uç noktada mühendislik."),
      locale: "tr",
      slug: "merhaba-uc",
      summary: "Neden uç nokta.",
      title: "Merhaba, uç",
    },
  ],
  ...overrides,
});

/** Creates a draft as `role`, then reads it back through the admin API. */
const createDraftAs = async (role: "editor" | "owner") => {
  const { cookie } = await signInAs(role);
  const created = await jsonRequest(
    "/api/admin/posts",
    "POST",
    postInput({
      status: "draft",
      translations: [
        {
          content: paragraph("Draft body"),
          locale: "en",
          slug: `draft-by-${role}`,
          summary: "S",
          title: `Draft by ${role}`,
        },
      ],
    }),
    { cookie }
  );
  const { id } = await created.json<{ id: string }>();
  const fetched = await request(`/api/admin/posts/${id}`, {
    headers: { cookie },
  });
  const { status } = await fetched.json<{ status: string }>();
  return { created: created.status, fetched: fetched.status, status };
};

describe("posts", () => {
  it("lets editors and owners create drafts that exist in the admin API", async () => {
    // Regression: drafts used to assert an empty permission set, which denied every role.
    const editor = await createDraftAs("editor");
    const owner = await createDraftAs("owner");

    expect([editor, owner]).toStrictEqual([
      { created: 201, fetched: 200, status: "draft" },
      { created: 201, fetched: 200, status: "draft" },
    ]);
  });

  it("reports duplicate slugs as a conflict", async () => {
    const { cookie } = await signInAs("owner");
    await jsonRequest("/api/admin/posts", "POST", postInput(), { cookie });

    const duplicate = await jsonRequest(
      "/api/admin/posts",
      "POST",
      postInput(),
      { cookie }
    );

    expect(duplicate.status).toBe(409);
    await expect(duplicate.json()).resolves.toMatchObject({ code: "conflict" });
  });

  it("enforces RBAC on admin routes", async () => {
    const anonymous = await jsonRequest(
      "/api/admin/posts",
      "POST",
      postInput()
    );
    const { cookie } = await signInAs("viewer");
    const viewer = await jsonRequest("/api/admin/posts", "POST", postInput(), {
      cookie,
    });

    expect(anonymous.status).toBe(401);
    expect(viewer.status).toBe(403);
  });

  it("forbids viewers from updating or deleting posts", async () => {
    const { cookie } = await signInAs("viewer");
    const id = crypto.randomUUID();

    const update = await jsonRequest(
      `/api/admin/posts/${id}`,
      "PUT",
      postInput(),
      { cookie }
    );
    const remove = await request(`/api/admin/posts/${id}`, {
      headers: { cookie, origin: ORIGIN },
      method: "DELETE",
    });

    expect([update.status, remove.status]).toStrictEqual([403, 403]);
  });

  it("rejects unsafe links with field-level issues", async () => {
    const { cookie } = await signInAs("owner");
    const unsafeLink = {
      content: [
        {
          // oxlint-disable-next-line no-script-url -- the payload under test.
          marks: [{ attrs: { href: "javascript:alert(1)" }, type: "link" }],
          text: "x",
          type: "text",
        },
      ],
      type: "paragraph",
    };
    const input = postInput({
      translations: [
        {
          content: { content: [unsafeLink], type: "doc" },
          locale: "en",
          slug: "unsafe",
          summary: "S",
          title: "T",
        },
      ],
    });

    const response = await jsonRequest("/api/admin/posts", "POST", input, {
      cookie,
    });
    const problem = await response.json<{
      code: string;
      issues: { path: unknown[] }[];
    }>();

    expect(response.status).toBe(422);
    expect(problem.code).toBe("validation_failed");
    expect(problem.issues[0]?.path).toStrictEqual([
      "translations",
      0,
      "content",
      "content",
    ]);
  });

  it("rejects node types the editor cannot produce as a validation failure", async () => {
    const { cookie } = await signInAs("owner");
    const input = postInput({
      translations: [
        {
          content: {
            content: [
              { attrs: { src: "https://example.com" }, type: "iframe" },
            ],
            type: "doc",
          },
          locale: "en",
          slug: "unknown-node",
          summary: "S",
          title: "T",
        },
      ],
    });

    const response = await jsonRequest("/api/admin/posts", "POST", input, {
      cookie,
    });
    const problem = await response.json<{
      code: string;
      issues: { path: unknown[] }[];
    }>();

    expect(response.status).toBe(422);
    expect(problem.issues[0]?.path).toStrictEqual([
      "translations",
      0,
      "content",
    ]);
  });
});
