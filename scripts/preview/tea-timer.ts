// bun scripts/preview/tea-timer.ts <folder>: makes <folder>/tea-timer, the app's tour sample as a repo of its own, for the
// preview's /try page (scripts/preview/publish.sh --try). It is made by apps/local/sample.ts itself, which builds the repo in a
// temporary folder and deletes it once it has the sample's JSON: loaded here with that folder made <folder> and kept, so the
// clone is the sample, commit for commit, with its agent's tour in its git folder.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { plugin } from "bun";

const out = path.resolve(process.argv[2] ?? "");
if (!process.argv[2] || existsSync(path.join(out, "tea-timer"))) {
  console.error(
    "usage: bun scripts/preview/tea-timer.ts <folder>, which holds no tea-timer yet"
  );
  process.exit(2);
}
const MADE = 'mkdtempSync(join(tmpdir(), "treefy-sample-"))';
const GONE = "rmSync(dirname(top), { recursive: true, force: true });";
plugin({
  setup(build) {
    build.onLoad({ filter: /apps\/local\/sample\.ts$/u }, ({ path: file }) => {
      const text = readFileSync(file, "utf-8");
      if (!(text.includes(MADE) && text.includes(GONE))) {
        throw new Error(
          "apps/local/sample.ts no longer makes its repo as this script expects"
        );
      }
      return {
        contents: text.replace(MADE, JSON.stringify(out)).replace(GONE, ""),
        loader: "ts",
      };
    });
  },
});
const { sample } = await import(
  path.resolve(import.meta.dirname, "../../apps/local/sample.ts")
);
await sample();
console.log(path.join(out, "tea-timer"));
