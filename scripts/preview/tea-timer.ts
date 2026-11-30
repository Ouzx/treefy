// bun scripts/preview/tea-timer.ts <folder>: makes <folder>/tea-timer, the app's tour sample as a repo of its own, for the
// preview's /try page (scripts/preview/publish.sh --try): apps/local/sample.ts makes it there and keeps it, so the clone is the
// sample, commit for commit, with its agent's tour in its git folder.
import { existsSync } from "node:fs";
import path from "node:path";

import { sample } from "../../apps/local/sample.ts";

const out = path.resolve(process.argv[2] ?? "");
if (!process.argv[2] || existsSync(path.join(out, "tea-timer"))) {
  console.error(
    "usage: bun scripts/preview/tea-timer.ts <folder>, which holds no tea-timer yet"
  );
  process.exit(2);
}
await sample(out);
console.log(path.join(out, "tea-timer"));
