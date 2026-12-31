import { auth } from "@orkide/auth";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

const signUp = async (email: string, emailVerified = true) => {
  const { internalAdapter } = await auth.$context;
  return internalAdapter.createUser(
    { email, emailVerified, name: "Someone" },
    { method: "admin" }
  );
};

describe("closed sign-up", () => {
  it("makes the address in OWNER_EMAIL the owner, whatever its case", async () => {
    await expect(signUp(env.OWNER_EMAIL.toUpperCase())).resolves.toMatchObject({
      role: "owner",
    });
  });

  it("refuses any other address, and the owner's while it is unverified", async () => {
    await expect(signUp("ada@example.com")).rejects.toThrow(
      "Sign-up is restricted."
    );
    await expect(signUp(env.OWNER_EMAIL, false)).rejects.toThrow(
      "Sign-up is restricted."
    );
  });
});
