/**
 * The API's D1 database from the command line, through cf: the local state that `vite dev` keeps
 * in `.cloudflare/state` (the default), or production with `--remote` (signed in with
 * `cf auth login`, or `CLOUDFLARE_API_TOKEN` in CI).
 *
 *   node scripts/d1.ts migrate [--remote]
 *   node scripts/d1.ts execute [--remote] (--command <sql> | --file <path>)
 *
 * Other scripts import `query`. `cf d1 raw` takes its SQL as one argument, so statements travel in
 * batches under Linux's 128 KiB limit for an argument; each batch is one D1 transaction.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

import config from "../cloudflare.config.ts";

type Value = string | number | null;
export type Row = Record<string, Value>;

const api = path.resolve(import.meta.dirname, "..");
const migrations = path.resolve(api, "../../packages/db/migrations");
const database = config({ isPreview: false, mode: "production" }).worker.env.DB
  .id;
/** `MAX_ARG_STRLEN` is 128 KiB; the rest is room for the batch's JSON. */
const limit = 120 * 1024;

const cf = (args: string[], output: "pipe" | "inherit") =>
  execFileSync("pnpm", ["exec", "cf", ...args], {
    cwd: api,
    encoding: "utf-8",
    maxBuffer: 512 * 1024 * 1024,
    stdio: ["ignore", output, "inherit"],
  });

const where = (args: readonly string[]) =>
  args.includes("--remote") ? [] : ["--local"];

/** Runs statements in order, in as few batches as fit, and returns each one's rows. */
export const query = (
  statements: readonly string[],
  args: readonly string[]
): Row[][] => {
  const batches: string[][] = [];
  let size = limit;
  for (const sql of statements) {
    const bytes = Buffer.byteLength(JSON.stringify({ sql }));
    if (bytes > limit) {
      throw new Error(
        `A statement of ${bytes} bytes is over what cf takes in one argument: ${sql.slice(0, 80)}…`
      );
    }
    if (size + bytes > limit) {
      batches.push([]);
      size = 0;
    }
    batches.at(-1)?.push(sql);
    size += bytes + 1;
  }
  return batches.flatMap((batch) => {
    const output = cf(
      [
        "d1",
        "raw",
        database,
        ...where(args),
        // One `--flag=value` word: SQL may start with `--`, which would read as a flag.
        `--batch=${JSON.stringify(batch.map((sql) => ({ sql })))}`,
      ],
      "pipe"
    );
    return (
      JSON.parse(output) as {
        results: { columns: string[]; rows: Value[][] };
      }[]
    ).map(({ results }) =>
      results.rows.map((row) =>
        Object.fromEntries(
          results.columns.map((column, index) => [column, row[index] ?? null])
        )
      )
    );
  });
};

if (import.meta.main) {
  const [command, ...args] = process.argv.slice(2);
  const option = (name: string) => args[args.indexOf(name) + 1];
  if (command === "migrate") {
    cf(
      [
        "d1",
        "migrations",
        "apply",
        database,
        ...where(args),
        "--dir",
        migrations,
        // Drizzle v1 writes one folder per migration.
        "--pattern",
        `${migrations}/*/migration.sql`,
      ],
      "inherit"
    );
  } else if (
    command === "execute" &&
    (args.includes("--command") || args.includes("--file"))
  ) {
    const sql = args.includes("--file")
      ? readFileSync(path.resolve(api, option("--file") ?? ""), "utf-8")
      : (option("--command") ?? "");
    cf(["d1", "raw", database, ...where(args), `--sql=${sql}`], "inherit");
  } else {
    process.stderr.write(
      "Usage: node scripts/d1.ts migrate [--remote]\n       node scripts/d1.ts execute [--remote] (--command <sql> | --file <path>)\n"
    );
    process.exit(1);
  }
}
