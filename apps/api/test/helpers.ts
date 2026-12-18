import { auth } from "@orkide/auth";
import type { Role } from "@orkide/auth";
import { db, generateId } from "@orkide/db";
import { user } from "@orkide/db/schema";
import { makeSignature } from "better-auth/crypto";
import { env, exports } from "cloudflare:workers";

export const ORIGIN = "http://localhost:4321";

/**
 * The Worker's own fetch handler. cf types `exports` from the config, whose entrypoint is a path
 * (`scripts/d1.ts` imports the config in Node, which refuses cf's typed-entrypoint import), so it
 * cannot know the module has a default export.
 */
const worker = exports.default as Fetcher;

/** Sends a request through the Worker's real fetch handler (full middleware stack). */
export const request = (path: string, init: RequestInit = {}) =>
  worker.fetch(new Request(`${ORIGIN}${path}`, init));

/** GETs `path` and parses the JSON body. */
export const getJson = async <T = unknown>(path: string): Promise<T> => {
  const response = await request(path);
  return response.json<T>();
};

export const jsonRequest = (
  path: string,
  method: string,
  body: unknown,
  headers: HeadersInit = {}
) =>
  request(path, {
    body: JSON.stringify(body),
    headers: { "content-type": "application/json", origin: ORIGIN, ...headers },
    method,
  });

/**
 * Creates a user with `role` and a real Better Auth session, returning the signed session cookie.
 * The user row is inserted directly so tests can provision roles the closed sign-up hook forbids.
 */
export const signInAs = async (
  role: Role
): Promise<{ cookie: string; userId: string }> => {
  const userId = generateId();
  await db.insert(user).values({
    email: `${role}-${userId}@orkide.test`,
    emailVerified: true,
    id: userId,
    name: `Test ${role}`,
    role,
  });
  const context = await auth.$context;
  const session = await context.internalAdapter.createSession(userId);
  const signature = await makeSignature(session.token, env.BETTER_AUTH_SECRET);
  return {
    cookie: `orkide.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
    userId,
  };
};
