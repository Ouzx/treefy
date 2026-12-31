import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { db } from "@orkide/db";
import * as schema from "@orkide/db/schema";
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { env } from "cloudflare:workers";
import { z } from "zod";

import { createAuthOptions } from "./options.ts";
import type { Role } from "./permissions.ts";

/** Bindings this package reads. Validated once at module load so misconfiguration fails fast. */
const authEnvSchema = z.object({
  BETTER_AUTH_SECRET: z.string().min(32),
  BETTER_AUTH_URL: z.url(),
  /** Both, or no GitHub sign-in: a site whose OAuth app isn't made yet still serves everything else. */
  GITHUB_CLIENT_ID: z.string().min(1).optional(),
  GITHUB_CLIENT_SECRET: z.string().min(1).optional(),
  /** The one address that can create an account, which becomes the `owner`. */
  OWNER_EMAIL: z.email().toLowerCase(),
});

const authEnv = authEnvSchema.parse(env);
const OWNER: Role = "owner";

/**
 * Process-wide Better Auth instance. Sign-up is closed: only the owner's email can create an
 * account, and it is provisioned as the owner. Further users are invited by an owner.
 */
export const auth = betterAuth({
  ...createAuthOptions({
    baseURL: authEnv.BETTER_AUTH_URL,
    github:
      authEnv.GITHUB_CLIENT_ID && authEnv.GITHUB_CLIENT_SECRET
        ? {
            clientId: authEnv.GITHUB_CLIENT_ID,
            clientSecret: authEnv.GITHUB_CLIENT_SECRET,
          }
        : undefined,
    secret: authEnv.BETTER_AUTH_SECRET,
  }),
  database: drizzleAdapter(db, { provider: "sqlite", schema }),
  databaseHooks: {
    user: {
      create: {
        before: (user) => {
          // The check is only as strong as the provider's proof that the email is owned.
          if (!(
            user.emailVerified &&
            user.email.toLowerCase() === authEnv.OWNER_EMAIL
          )) {
            throw new APIError("FORBIDDEN", {
              message: "Sign-up is restricted.",
            });
          }
          return Promise.resolve({ data: { ...user, role: OWNER } });
        },
      },
    },
  },
});

export type Auth = typeof auth;
export type Session = Auth["$Infer"]["Session"];

export {
  hasPermission,
  isRole,
  statements,
  roles,
  type Permissions,
  type Role,
} from "./permissions.ts";
