import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach } from "vitest";

// Storage is isolated per test file; migrate once, then give every test empty tables.
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);

const { results: all } = await env.DB.prepare(
  "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'd1_%' AND name NOT LIKE '_cf_%'"
).all<{ name: string; sql: string }>();
// A full-text table keeps its data in shadow tables (`<name>_data`, …) that only it may write.
const virtual = all
  .filter(({ sql }) => sql.startsWith("CREATE VIRTUAL TABLE"))
  .map(({ name }) => name);
const tables = all.filter(
  ({ name }) => !virtual.some((owner) => name.startsWith(`${owner}_`))
);

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare("PRAGMA defer_foreign_keys = ON"),
    ...tables.map(({ name }) => env.DB.prepare(`DELETE FROM "${name}"`)),
  ]);
});
