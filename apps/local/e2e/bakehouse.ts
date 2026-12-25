import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { savePrereview } from "../shared/notes";

// A change to read as one page (ADR-158): nodes of a sentence beside ones with code, a flow of many streets, a tree that goes deep,
// code no node explains, and the branch in the middle of a stack

const STREETS = [
  "Mill Lane",
  "Baker Street",
  "Old Bridge",
  "Church Hill",
  "The Quay",
  "Station Road",
  "Rye Close",
  "Oven Yard",
  "North Gate",
  "Orchard Way",
  "Weir Walk",
  "Last House",
];
const fileOf = (street: string) =>
  `src/round/${street.toLowerCase().replaceAll(" ", "-")}.ts`;
const nameOf = (street: string) => street.replaceAll(" ", "");

/** A street of the round: its code, some streets with many houses. */
const street = (name: string, i: number, turn: number) =>
  [
    `/** ${name}: its houses, in the order the bicycle passes them. */`,
    `export function ride${nameOf(name)}(bag: string[]) {`,
    ...Array.from(
      { length: 6 + (i % 4) * 9 },
      (_, k) =>
        `  ring(${k + 1}, bag[${k}]${turn && k % 3 === 1 ? ", quietly" : ""});`
    ),
    turn ? "  return bag.slice(1);" : "  return bag;",
    "}",
    "",
  ].join("\n");

/** A level of the oven's tree under the one before: twelve deep, further than a side panel is wide. */
const DEEP = [
  "the oven",
  "its floor",
  "the back row",
  "the left tray",
  "its third tin",
  "the loaf in it",
  "its crust",
  "the corner of it",
  "the seeds there",
  "the darkest seed",
  "its scent",
  "the memory of it",
];
const deep = (now: string) =>
  DEEP.map((name, i) =>
    i
      ? `${"    ".repeat(i - 1)}└── ${name} → is watched${now} by the baker`
      : ""
  )
    .slice(1)
    .join("\n    ");

const tree = (title: string, legend: string, lines: string) =>
  `# ${title}\n\n\`\`\`tree\n${legend}${lines}\n\`\`\`\n`;

/** The till's doc: what it was, or as a branch leaves it, its cases naming their part of the code or not. */
const till = (on: boolean, named = false) => {
  const at = (words: string) => (named ? ` #\`${words}\`` : "");
  return tree(
    "The till",
    "",
    `The till: what came in, counted at noon
├── coins → by their size
├── counted → every coin and note, once → src/till/count.ts#count
│   ├── a coin bent → weighed, not measured${on ? at("if (coin.bent)") : ""}
│   ├── a note torn → ${on ? `taped, it counts whole${at('if (note.torn === "taped")')}` : "it counts for nothing"}
${on ? `│   ├── a button → goes to the cat${at('if (coin.metal === "none")')}\n` : ""}│   ├── from abroad → kept apart, for the baker's holiday${on ? at("if (note.from !== HOME)") : ""}
│   └── short → the rider is asked${on ? `, twice${at("if (sum < due) { const found")}` : ", kindly"}
│       └── still short → the baker pays
└── notes → by their face`
  );
};

/** The till's one function, long enough that no one reads all of it in a line: `on`, as a branch leaves it. */
const count = (on: boolean) => `import { ask, pay } from "./people";

export const HOME = "here";
const WEIGHT = { copper: 3, silver: 5, gold: 9 };

export interface Coin {
  metal: "copper" | "silver" | "gold" | "none";
  bent: boolean;
  worth: number;
  grams: number;
}
export interface Note {
  face: number;
  from: string;
  torn: "no" | "yes" | "taped";
}

/** What came in, in cents: every coin and note once, and nothing twice. */
export function count(coins: Coin[], notes: Note[], due: number) {
  let sum = 0;
  const abroad: Note[] = [];
  const cat: Coin[] = [];

  for (const coin of coins) {
${
  on
    ? `    if (coin.metal === "none") {
      cat.push(coin);
      continue;
    }
`
    : ""
}    if (coin.bent) {
      sum += Math.round(coin.grams / WEIGHT[coin.metal${on ? "" : ' as "gold"'}]) * coin.worth;
      continue;
    }
    sum += coin.worth;
  }

  for (const note of notes) {
    if (note.from !== HOME) {
      abroad.push(note);
      continue;
    }
    if (note.torn === "yes") {
      continue;
    }
${
  on
    ? `    if (note.torn === "taped") {
      sum += note.face * 100;
      continue;
    }
`
    : ""
}    sum += note.face * 100;
  }

  // The drawer, by hand, in the order the baker likes
  const drawer = {
    copper: coins.filter((c) => c.metal === "copper").length,
    silver: coins.filter((c) => c.metal === "silver").length,
    gold: coins.filter((c) => c.metal === "gold").length,
    paper: notes.length - abroad.length,
  };

  if (sum < due) {
    const found = ask("rider", due - sum);
${on ? '    sum += found || ask("rider", due - sum);' : "    sum += found;"}
    if (sum < due) {
      sum += pay("baker", due - sum);
    }
  }

  return { sum, drawer, abroad, cat };
}

export const empty = () => count([], [], 0);
`;

const docs = (on: boolean): Record<string, string> => ({
  "docs/index.md": tree(
    "Bakehouse",
    "",
    `Bakehouse: bread asked for at night, baked before dawn, at the door by seven
├── an order → [[docs/orders]]
├── the bake → [[docs/bake]]
├── the round → [[docs/round]]
├── the till → [[docs/till]]
└── the staff → [[docs/staff]]`
  ),
  "docs/orders.md": `${tree(
    "An order",
    "Legend: ① must read\n",
    `An order: what a customer asks for, kept until it's at their door (src/orders/order.ts#Order)
├── 1. placed → until ten at night, for the next morning → src/orders/place.ts#place
├── 2. paid → at the door or ahead, never kept by us → src/orders/pay.ts#pay
├── 3. changed → until the dough is made${on ? ", by the customer alone" : ""} → src/orders/change.ts#change
├── 4. called off → its money goes back the way it came${on ? "" : ", in a week"}
${
  on
    ? `└── 5. ① ordered again → one press asks for what came last week
    │     its prices are today's, never last week's
    └── what each asks → a loaf little, a cake a lot → src/orders/again.ts#again
        ├── of a loaf → its size and its flour, as they were
        ├── of a cake → a day more, and its words asked again
        ├── keepOrder → the old one stays as it was, paid and closed
        └── a whole week → each day by itself, so one called off stops none`
    : "└── 5. ordered again → by hand, over the counter"
}`
  )}
## placed

The clock on the wall decides, not the customer's phone.
${
  on
    ? `
## ordered again

A customer who had bread last week most often wants the same bread this week. One press copies the order, and asks only for what
can't be known: the day, and for a cake its words.

An order copied is a new order. It has its own number, it's paid again, and calling it off leaves the old one alone.
`
    : ""
}`,
  "docs/bake.md": tree(
    "The bake",
    "",
    `The bake: from flour to a crust, in the dark
├── the dough → rests four hours, a cold night longer → src/bake/dough.ts#rest
└── the oven → is lit at three${on ? ", at two on a Saturday" : ""} → src/bake/oven.ts#light
    ${deep(on ? " all night" : "")}`
  ),
  "docs/round.md": tree(
    "The round",
    "",
    `The round: a bicycle, two bags, twelve streets
${STREETS.map(
  (name, i) =>
    `${i === STREETS.length - 1 ? "└──" : "├──"} ${name} → ${on && i % 4 === 0 ? "the bell rung softly before six" : "each house in turn"} → ${fileOf(name)}#ride${nameOf(name)}`
).join("\n")}`
  ),
  "docs/till.md": till(false),
  "docs/staff.md": tree(
    "The staff",
    "",
    `The staff: who is awake when
├── the baker → from two
├── the rider → from six
└── the cat → never`
  ),
});

const code = (on: boolean): Record<string, string> => ({
  "src/orders/order.ts": `export interface Order {
  id: string;
  loaves: string[];
  /** The morning it's for. */
  day: string;${on ? "\n  /** The order it was copied from. */\n  from?: string;" : ""}
}
`,
  "src/orders/place.ts": `import type { Order } from "./order";

/** Orders close at ten at night. */
export const CLOSES = 22;

export function place(order: Order, now: Date) {
  if (now.getHours() >= CLOSES) {
    throw new Error("${on ? "The dough is made: order for the day after" : "Closed"}");
  }
  return order;
}
`,
  "src/till/count.ts": count(false),
  "src/till/people.ts": `export const ask = (who: string, cents: number) =>
  who === "rider" ? Math.min(cents, 40) : 0;
export const pay = (_who: string, cents: number) => cents;
`,
  "src/orders/pay.ts": `export function pay(cents: number) {
  return { cents, kept: false };
}
`,
  "src/orders/change.ts": `import type { Order } from "./order";

export function change(order: Order, loaves: string[]${on ? ", by: string" : ""}) {${on ? '\n  if (by !== order.id.split("-")[0]) {\n    throw new Error("Only who ordered it changes it");\n  }' : ""}
  return { ...order, loaves };
}
`,
  "src/bake/dough.ts": `export const HOURS = 4;

export function rest(cold: boolean) {
  return cold ? HOURS * 2 : HOURS;
}
`,
  "src/bake/oven.ts": `export function light(day: number) {
  return ${on ? "day === 6 ? 2 : 3" : "3"};
}
`,
  ...Object.fromEntries(
    STREETS.map((name, i) => [fileOf(name), street(name, i, Number(on))])
  ),
  ...(on && {
    "src/orders/again.ts": `import type { Order } from "./order";

/** What a cake's order asks again: nobody wants last year's birthday on it. */
const WORDS = /cake/i;

/** Last week's order, asked for again: a new one, with a number of its own. */
export function again(old: Order, day: string, words?: string): Order {
  const cake = old.loaves.some((loaf) => WORDS.test(loaf));
  if (cake && !words) {
    throw new Error("A cake says something new each time");
  }
  return {
    ...old,
    id: \`\${old.id.split("-")[0]}-\${day}\`,
    day: cake ? dayAfter(day) : day,
    from: old.id,
  };
}

const dayAfter = (day: string) => {
  const at = new Date(day);
  at.setDate(at.getDate() + 1);
  return at.toISOString().slice(0, 10);
};
`,
    "src/bell.ts": `export const ring = (house: number, loaf?: string, how = "gladly") =>
  loaf ? \`\${house}: \${loaf}, \${how}\` : undefined;
`,
    "test/again.test.ts": `import { again } from "../src/orders/again";

const old = { id: "ada-1", loaves: ["rye"], day: "2026-11-20" };
console.assert(again(old, "2026-11-27").from === "ada-1");
`,
  }),
});

/** Makes the repo in a folder: main, and a stack of six branches, the one to read its fourth. Gives its folder. */
export function bakehouse(top: string) {
  const dir = join(top, "bakehouse");
  mkdirSync(dir);
  let minute = 0;
  const git = (...args: string[]) => {
    const at = `2026-11-28T09:${String(minute).padStart(2, "0")}:00Z`;
    minute += args[0] === "commit" ? 1 : 0;
    return execFileSync("git", ["-C", dir, ...args], {
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_AUTHOR_NAME: "Ada Rye",
        GIT_AUTHOR_EMAIL: "ada@example.com",
        GIT_COMMITTER_NAME: "Ada Rye",
        GIT_COMMITTER_EMAIL: "ada@example.com",
        GIT_AUTHOR_DATE: at,
        GIT_COMMITTER_DATE: at,
      },
    });
  };
  const write = (files: Record<string, string>) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
  };
  const commit = (subject: string) => {
    git("add", "-A");
    git("commit", "-qm", subject);
  };
  git("init", "-q", "-b", "main");
  write({ "README.md": "# Bakehouse\n\nMade up, and never open.\n" });
  write({ ...docs(false), ...code(false) });
  commit("chore: the bakehouse");
  for (const [i, name] of ["flour", "prices", "counter"].entries()) {
    git("checkout", "-q", "-b", `wt/${name}`);
    write({ [`src/${name}.ts`]: `export const ${name} = ${i + 1};\n` });
    commit(`feat: the ${name}`);
  }
  git("checkout", "-q", "-b", "wt/order-again");
  write(docs(true));
  commit("docs: an order asked for again");
  write(code(true));
  commit("feat: last week's order, asked for again in one press");
  for (const [i, name] of ["gift", "ribbon"].entries()) {
    git("checkout", "-q", "-b", `wt/${name}`);
    write({ [`src/${name}.ts`]: `export const ${name} = ${i + 1};\n` });
    commit(`feat: the ${name}`);
  }
  // Beside the stack, the till counted another way: its cases named by the code's own words, and not
  for (const [name, named] of [
    ["till", false],
    ["till-named", true],
  ] as const) {
    git("checkout", "-q", "-b", `wt/${name}`, "main");
    write({
      "docs/till.md": till(true, named),
      "src/till/count.ts": count(true),
    });
    commit("feat: a taped note counts whole, and a button is the cat's");
  }
  git("checkout", "-q", "main");
  savePrereview(join(dir, ".git/treefy"), {
    entry: "branch:wt/order-again",
    title: "Pre-review",
    written: "2026-11-28T10:00:00Z",
    steps: [
      {
        at: { doc: "docs/orders.md", node: "ordered again" },
        call: "✗",
        title: "A cake ordered late goes a day too far",
        text: "The day after is taken from the day asked for, not from today.",
      },
      {
        at: { doc: "docs/orders.md", node: "a whole week" },
        call: "?",
        title: "Seven orders, or one of seven days?",
        text: "The words say each day by itself, and no code makes them.",
      },
    ],
  });
  return dir;
}
