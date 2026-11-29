import { createRoute, z } from "@hono/zod-openapi";
import { postInputSchema, postRecordSchema } from "@orkide/validators/content";

import { createRouter } from "../../core/factory.ts";
import {
  assertPermission,
  requirePermission,
} from "../../core/middleware/auth.ts";
import { idParams, json, problems } from "../../core/responses.ts";
import { isPublishing } from "../../shared/documents.ts";
import * as service from "./post.service.ts";

const PostRecord = postRecordSchema.openapi("PostRecord");
const PostInput = postInputSchema.openapi("PostInput");

const admin = { security: [{ session: [] }], tags: ["Admin · Posts"] };

const adminList = createRoute({
  ...admin,
  method: "get",
  middleware: [requirePermission({ post: ["read"] })] as const,
  path: "/admin/posts",
  responses: {
    200: json(z.array(PostRecord), "Every post"),
    ...problems(401, 403),
  },
  summary: "List all posts",
});

const adminRead = createRoute({
  ...admin,
  method: "get",
  middleware: [requirePermission({ post: ["read"] })] as const,
  path: "/admin/posts/{id}",
  request: { params: idParams },
  responses: { 200: json(PostRecord, "The post"), ...problems(401, 403, 404) },
  summary: "Get a post for editing",
});

const create = createRoute({
  ...admin,
  method: "post",
  middleware: [requirePermission({ post: ["create"] })] as const,
  path: "/admin/posts",
  request: {
    body: {
      content: { "application/json": { schema: PostInput } },
      required: true,
    },
  },
  responses: {
    201: json(PostRecord, "Created"),
    ...problems(401, 403, 409, 422),
  },
  summary: "Create a post",
});

const update = createRoute({
  ...admin,
  method: "put",
  middleware: [requirePermission({ post: ["update"] })] as const,
  path: "/admin/posts/{id}",
  request: {
    body: {
      content: { "application/json": { schema: PostInput } },
      required: true,
    },
    params: idParams,
  },
  responses: {
    200: json(PostRecord, "Updated"),
    ...problems(401, 403, 404, 409, 422),
  },
  summary: "Replace a post",
});

const remove = createRoute({
  ...admin,
  method: "delete",
  middleware: [requirePermission({ post: ["delete"] })] as const,
  path: "/admin/posts/{id}",
  request: { params: idParams },
  responses: { 204: { description: "Deleted" }, ...problems(401, 403, 404) },
  summary: "Delete a post",
});

export const postRoutes = createRouter()
  .openapi(adminList, async (c) => c.json(await service.listAll(), 200))
  .openapi(adminRead, async (c) =>
    c.json(await service.getById(c.req.valid("param").id), 200)
  )
  .openapi(create, async (c) => {
    const input = c.req.valid("json");
    if (isPublishing(input.status)) {
      assertPermission(c.var.user, { post: ["publish"] });
    }
    return c.json(await service.create(input, c.var.user.id), 201);
  })
  .openapi(update, async (c) => {
    const input = c.req.valid("json");
    if (isPublishing(input.status)) {
      assertPermission(c.var.user, { post: ["publish"] });
    }
    return c.json(await service.update(c.req.valid("param").id, input), 200);
  })
  .openapi(remove, async (c) => {
    await service.remove(c.req.valid("param").id);
    return c.body(null, 204);
  });
