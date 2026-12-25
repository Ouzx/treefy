import { textOf } from "@treefy/core";
import { describe, expect, it } from "vitest";

import { chipHtml, rows } from "./tree.ts";

const tree = `
Upload a batch: back up the new photos
├── 1. pick the batch → src/upload.ts#nextBatch
├── 2. send it → src/upload.ts#send
│   ├── sent → mark it backed up
│   └── failed → retry ← see [[docs/retry|Retries]]
└── 3. tell the user → src/notify.ts#summary
`;

describe(rows, () => {
  it("places each node as the app draws it: its depth, the lines passing it, its last sibling, its children", () => {
    const list = rows(tree);

    expect(
      list.map(({ depth, guides, kids, last }) => ({
        depth,
        guides,
        kids,
        last,
      }))
    ).toStrictEqual([
      { depth: 0, guides: [], kids: true, last: undefined },
      { depth: 1, guides: [], kids: false, last: false },
      { depth: 1, guides: [], kids: true, last: false },
      { depth: 2, guides: [true], kids: false, last: false },
      { depth: 2, guides: [true], kids: false, last: true },
      { depth: 1, guides: [], kids: false, last: true },
    ]);
  });

  it("reads a line as the app's drawn style does: its step, its name, what it says, and the code it names", () => {
    const [, pick, , sent, failed] = rows(tree);

    expect({
      desc: textOf(pick?.desc ?? []),
      label: pick?.label,
      refs: pick?.refs.map((ref) => ref.text),
      step: pick?.step,
    }).toStrictEqual({
      desc: "",
      label: "pick the batch",
      refs: ["src/upload.ts#nextBatch"],
      step: "1",
    });
    expect(textOf(sent?.desc ?? [])).toBe("mark it backed up");
    expect(textOf(failed?.desc ?? [])).toBe(
      "retry ← see [[docs/retry|Retries]]"
    );
  });

  it("drops an arrow the code it led to left at the end", () => {
    const [, node] = rows(
      "Retries\n└── offline → wait for the network → src/net.ts#online"
    );

    expect(textOf(node?.desc ?? [])).toBe("wait for the network");
  });

  it("marks what a diff tree added and removed", () => {
    const list = rows(
      "```diff\n Retries\n-├── wait a second\n+├── wait longer each time\n └── give up\n```"
    );

    expect(list.map((row) => [row.label, row.diff])).toStrictEqual([
      ["Retries", undefined],
      ["wait a second", "-"],
      ["wait longer each time", "+"],
      ["give up", undefined],
    ]);
  });

  it("reads an option's letter as a step's number, for its badge", () => {
    const [a, b] = rows(
      "Find the file\n└── look in turn\n    ├── A. a flag → that file\n    └── B. else the default"
    ).slice(2);

    expect([a?.option, a?.label, b?.option, b?.step]).toStrictEqual([
      "A",
      "a flag",
      "B",
      undefined,
    ]);
  });

  it("marks a must-read node, and every node under it, as the legend names its marker", () => {
    const list = rows(
      "Legend: ① must read\nConfig\n├── read the file\n└── ① the token never comes from it\n    └── a token in the file is refused"
    );

    expect(list.map((row) => row.must)).toStrictEqual([
      false,
      false,
      true,
      true,
    ]);
  });
});

describe(chipHtml, () => {
  it("draws a reference to code by its symbol's or its file's name, its path out of sight and in the tooltip", () => {
    expect(chipHtml("src/job.ts#retry", true)).toBe(
      '<span class="s-chip" data-is="code" title="src/job.ts#retry"><span class="s-as">src/job.ts#</span>retry</span>'
    );
    // In a reply, with its file
    expect(chipHtml("src/job.ts#retry", "file")).toContain(
      '<span class="s-as">src/</span>job.ts#retry</span>'
    );
  });

  it("draws a chip by its value, its kind out of sight, and a route by its method and path", () => {
    expect(chipHtml("state#NEW")).toBe(
      '<span class="s-chip" data-is="state" title="State"><span class="s-as">state#</span>NEW</span>'
    );
    expect(chipHtml('http#"GET|POST /a/<id>"')).toBe(
      '<span class="s-chip s-http" data-is="http" title="HTTP"><span class="s-as">http#&quot;</span><span class="s-method" data-is="GET">GET</span><span class="s-as">|</span><span class="s-method" data-is="POST">POST</span> /a/<span class="s-param">&lt;id&gt;</span><span class="s-as">&quot;</span></span>'
    );
  });
});
