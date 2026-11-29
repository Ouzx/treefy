import {
  createExecutionContext,
  createMessageBatch,
  getQueueResult,
} from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { jsonRequest, signInAs } from "../../../test/helpers.ts";
import { queue } from "../../queue.ts";
import { submit } from "./contact.service.ts";

const submission = {
  body: "I would like to talk about an edge-first project.",
  email: "ada@example.com",
  locale: "tr",
  name: "Ada",
  turnstileToken: "token",
} as const;

/** Routes outbound calls to fakes for Turnstile and Resend; everything else is unexpected. */
const mockProviders = ({
  human = true,
  hostname = "localhost",
  resendStatus = 200,
} = {}) => {
  const sent: {
    body: Record<string, unknown>;
    idempotencyKey: string | null;
  }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const request = new Request(input, init);
    if (request.url.startsWith("https://challenges.cloudflare.com/")) {
      return Response.json({ hostname, success: human });
    }
    if (request.url.startsWith("https://api.resend.com/emails")) {
      sent.push({
        body: await request.json(),
        idempotencyKey: request.headers.get("idempotency-key"),
      });
      return resendStatus === 200
        ? Response.json({ id: crypto.randomUUID() })
        : Response.json(
            {
              message: "Invalid `to` field.",
              name: "validation_error",
              statusCode: resendStatus,
            },
            { status: resendStatus }
          );
    }
    throw new Error(`Unexpected fetch: ${request.url}`);
  });
  return sent;
};

/** A message as the site's form once stored it: the form is gone with the contact page, its service and jobs stay. */
const storedMessageId = () =>
  submit(submission, { ip: undefined, userAgent: undefined });

describe("contact jobs", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("emails the owner with a stable idempotency key", async () => {
    const sent = mockProviders();
    const messageId = await storedMessageId();
    const batch = createMessageBatch("treefy-jobs", [
      {
        attempts: 1,
        body: { messageId, type: "contact.notify-owner" },
        id: "1",
        timestamp: new Date(),
      },
    ]);
    const context = createExecutionContext();

    await queue(batch, env, context);
    const result = await getQueueResult(batch, context);

    expect(result.explicitAcks).toStrictEqual(["1"]);
    expect(sent.map((email) => email.idempotencyKey)).toStrictEqual([
      `contact-notify/${messageId}`,
    ]);
    expect(
      sent.every((email) => email.body.to !== "ada@example.com")
    ).toBeTruthy();
  });

  it("acknowledges permanently rejected emails instead of retrying them", async () => {
    mockProviders({ resendStatus: 422 });
    const messageId = await storedMessageId();
    const batch = createMessageBatch("treefy-jobs", [
      {
        attempts: 1,
        body: { messageId, type: "contact.notify-owner" },
        id: "1",
        timestamp: new Date(),
      },
      { attempts: 1, body: { nonsense: true }, id: "2", timestamp: new Date() },
    ]);
    const context = createExecutionContext();

    await queue(batch, env, context);
    const result = await getQueueResult(batch, context);

    expect(result.explicitAcks).toStrictEqual(["1", "2"]);
    expect(result.retryMessages).toStrictEqual([]);
  });
});

describe("inbox RBAC", () => {
  it("forbids viewers and editors from reading or updating messages", async () => {
    const statuses: number[] = [];
    for (const role of ["viewer", "editor"] as const) {
      // oxlint-disable-next-line no-await-in-loop -- sequential sessions keep the order stable.
      const { cookie } = await signInAs(role);
      // oxlint-disable-next-line no-await-in-loop -- see above.
      const read = await jsonRequest("/api/admin/messages", "GET", undefined, {
        cookie,
      });
      // oxlint-disable-next-line no-await-in-loop -- see above.
      const update = await jsonRequest(
        `/api/admin/messages/${crypto.randomUUID()}`,
        "PATCH",
        { status: "read" },
        { cookie }
      );
      statuses.push(read.status, update.status);
    }

    expect(statuses).toStrictEqual([403, 403, 403, 403]);
  });
});
