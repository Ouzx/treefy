import { long, weekOf } from "@treefy/local/app/modules/time/words";
import { dayOf, sheet } from "@treefy/local/shared/time";

import { misused, read, show } from "../shared/command";
import type { Command } from "../shared/command";

type Days = ReturnType<typeof sheet>;
type Read = Days[number]["changes"][number];

const change = (c: Read) =>
  c.prs.length
    ? `${c.prs.map((p) => `${p.repo?.split("/").at(-1) ?? c.project}#${p.number}`).join(", ")} ${c.prs[0]!.title} (${c.name})`
    : `${c.project} ${c.name}`;

const inWords = (days: Days, from: string, to: string) =>
  [
    days.length
      ? `${long(days.reduce((n, d) => n + d.ms, 0))} read, ${from} to ${to}.`
      : `Nothing read, ${from} to ${to}.`,
    ...days.flatMap((d) => [
      `${d.day}, ${long(d.ms)}`,
      ...d.changes.map((c) => `- ${long(c.ms)}, ${change(c)}`),
    ]),
    "",
  ].join("\n");

export const time: Command = {
  name: "time",
  does: "how long the reviewer read each change, day by day, every project's",
  use: ["time [--from <day>] [--to <day>] [--json]"],
  more: `A day is 2026-12-25; none told is this week, from its Monday to today. Read alone: the app counts it, while its window is in front and a change is open in Review, the Wizard or Diff, and a pause of over five minutes isn't counted.
--json: a list of days, each day, ms, changes (project, top: its folder, entry, name, prs, ms).`,
  async run(words) {
    const { values } = read(
      words,
      { from: { type: "string" }, to: { type: "string" } },
      0
    );
    const { from = weekOf(new Date())[0]!, to = dayOf(Date.now()) } = values;
    for (const day of [from, to]) {
      if (!/^\d{4}-\d\d-\d\d$/.test(day)) {
        misused(`${day} is no day: write it as 2026-12-25`);
      }
    }
    const days = sheet(from, to);
    return show(values.json, days, () => inWords(days, from, to));
  },
};
