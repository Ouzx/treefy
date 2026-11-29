import { createRoute, z } from "@hono/zod-openapi";
import {
  contactMessageSchema,
  contactMessageStatusSchema,
  contactMessageUpdateSchema,
} from "@orkide/validators/contact";

import { createRouter } from "../../core/factory.ts";
import { requirePermission } from "../../core/middleware/auth.ts";
import { idParams, json, problems } from "../../core/responses.ts";
import * as service from "./contact.service.ts";

const ContactMessage = contactMessageSchema.openapi("ContactMessage");

const admin = { security: [{ session: [] }], tags: ["Admin · Inbox"] };

const inbox = createRoute({
  ...admin,
  method: "get",
  middleware: [requirePermission({ message: ["read"] })] as const,
  path: "/admin/messages",
  request: {
    query: z.object({ status: contactMessageStatusSchema.optional() }),
  },
  responses: {
    200: json(z.array(ContactMessage), "Messages, newest first"),
    ...problems(401, 403),
  },
  summary: "List contact messages",
});

const update = createRoute({
  ...admin,
  method: "patch",
  middleware: [requirePermission({ message: ["update"] })] as const,
  path: "/admin/messages/{id}",
  request: {
    body: {
      content: { "application/json": { schema: contactMessageUpdateSchema } },
      required: true,
    },
    params: idParams,
  },
  responses: {
    204: { description: "Updated" },
    ...problems(401, 403, 404, 422),
  },
  summary: "Mark a message as read, archived or spam",
});

const remove = createRoute({
  ...admin,
  method: "delete",
  middleware: [requirePermission({ message: ["delete"] })] as const,
  path: "/admin/messages/{id}",
  request: { params: idParams },
  responses: { 204: { description: "Deleted" }, ...problems(401, 403, 404) },
  summary: "Delete a message",
});

export const contactRoutes = createRouter()
  .openapi(inbox, async (c) =>
    c.json(await service.list(c.req.valid("query").status), 200)
  )
  .openapi(update, async (c) => {
    await service.updateStatus(
      c.req.valid("param").id,
      c.req.valid("json").status
    );
    return c.body(null, 204);
  })
  .openapi(remove, async (c) => {
    await service.remove(c.req.valid("param").id);
    return c.body(null, 204);
  });
