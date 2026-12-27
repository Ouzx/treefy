import { readFileSync } from "node:fs";
import { join } from "node:path";

import { spans } from "@treefy/core";
import { expect, test } from "vitest";

import { chipped, DEL, DEL_, INS, INS_ } from "./chips";
import { prParts, render } from "./md";

const as = (text: string) => `<span class="s-as">${text}</span>`;
const chip = (is: string, says: string, v: string, html = v) =>
  `<span class="s-chip" data-is="${is}" data-v="${v}" title="${says}">${as(`${is}#`)}${html}</span>`;
const http = (v: string, html: string) =>
  `<span class="s-chip s-http" data-is="http" data-v="${v}" title="HTTP">${as("http#&quot;")}${html}${as("&quot;")}</span>`;
const m = (is: string, html = is) =>
  `<span class="s-method" data-is="${is}">${html}</span>`;
const id = (html: string) => `<span class="s-param">${html}</span>`;

test("a chip is drawn by its value, its kind there for a copy and in its tooltip; in code, a link or plain words nothing is", () => {
  expect(render("From state#NEW, or http#404: `state#NEW`")).toBe(
    `<p>From ${chip("state", "State", "NEW")}, or ${chip("http", "404 Not Found", "404")}: <code>state#NEW</code></p>\n`
  );
  expect(chipped("tag#&quot;a &amp; b&quot;!")).toBe(
    `<span class="s-chip" data-is="tag" data-v="a &amp; b" title="Tag">${as("tag#&quot;")}a &amp; b${as("&quot;")}</span>!`
  );
  for (const words of ["PATCH /orders/{id}", "color#red", "a 404"]) {
    expect(render(words)).toBe(`<p>${words}</p>\n`);
  }
  expect(render("[to state#NEW](https://example.com)")).toContain(
    ">to state#NEW</a>"
  );
});

test("an HTTP chip's method and path each for what it is; one it can't make sense of whole, in a frame as any other", () => {
  expect(chipped("http#&quot;PATCH /orders/{id}&quot;")).toBe(
    http("PATCH /orders/{id}", `${m("PATCH")} /orders/${id("{id}")}`)
  );
  expect(chipped("http#&quot;GET|POST /sent&quot;")).toBe(
    http("GET|POST /sent", `${m("GET")}${as("|")}${m("POST")} /sent`)
  );
  expect(chipped("http#4xx")).toBe(chip("http", "HTTP", "4xx"));
});

test("in quotes a value is as written: no star, bracket or tag in it is Markdown's", () => {
  expect(render('http#"GET /a/*" or http#"GET /[[...x]]/<id>/_b_"')).toBe(
    `<p>${http("GET /a/*", `${m("GET")} /a/${id("*")}`)} or ${http(
      "GET /[[...x]]/&lt;id&gt;/_b_",
      `${m("GET")} /${id("[[...x]]")}/${id("&lt;id&gt;")}/_b_`
    )}</p>\n`
  );
});

test("a chip whose value changed is both, whole, however little of it did; one come with the words round it is one", () => {
  const was = (v: string) =>
    chip("state", "State", v, `${DEL}${v}${DEL_}`).replace(
      ">state#<",
      `>${DEL}state#${DEL_}<`
    );
  const now = (v: string) =>
    chip("state", "State", v, `${INS}${v}${INS_}`).replace(
      ">state#<",
      `>${INS}state#${INS_}<`
    );
  expect(chipped(`to state#${DEL}OLD${DEL_}${INS}NEW${INS_}.`)).toBe(
    `to ${was("OLD")}${now("NEW")}.`
  );
  // Words are told apart at a dash, so a part of a value may change alone
  expect(chipped(`state#on-${DEL}hold${DEL_}${INS}way${INS_}`)).toBe(
    `${was("on-hold")}${now("on-way")}`
  );
  // The new one's words go on
  expect(chipped(`state#${DEL}A${DEL_}${INS}B or not${INS_}`)).toBe(
    `${was("A")}${now("B")}${INS} or not${INS_}`
  );
  expect(chipped(`${INS}then state#B${INS_}`)).toBe(
    `${INS}then ${INS_}${now("B")}`
  );
  // Marked from outside a tag: left as it is
  expect(chipped(`${INS}<b>state#B</b>${INS_}`)).toBe(
    `${INS}<b>${chip("state", "State", "B")}</b>${INS_}`
  );
});

test("a word made a chip is that chip come, its word said once; a chip made a word again is both", () => {
  const all = (on: string, off: string, v: string) =>
    chip("state", "State", v, `${on}${v}${off}`).replace(
      ">state#<",
      `>${on}state#${off}<`
    );
  expect(chipped(`From ${INS}state#${INS_}PAID, late`)).toBe(
    `From ${all(INS, INS_, "PAID")}, late`
  );
  expect(chipped(`From ${DEL}state#${DEL_}PAID.`)).toBe(
    `From ${all(DEL, DEL_, "PAID")}${INS}PAID${INS_}.`
  );
  // Its word changed with it
  expect(
    chipped(`${INS}state#${INS_}on-${DEL}hold${DEL_}${INS}way${INS_}`)
  ).toBe(`${DEL}on-hold${DEL_}${all(INS, INS_, "on-way")}`);
  // In quotes, which are the chip's own
  expect(chipped(`${INS}http#&quot;${INS_}GET /a${INS}&quot;${INS_} now`)).toBe(
    `${http("GET /a", `${m("GET", `${INS}GET${INS_}`)}${INS} /a${INS_}`).replaceAll(/>(http#&quot;|&quot;)</g, `>${INS}$1${INS_}<`)} now`
  );
});

test("in a route in quotes the method or the word that changed is marked, the route said once", () => {
  expect(
    chipped(`http#&quot;${DEL}POST${DEL_}${INS}PUT${INS_} /a/{id}&quot;`)
  ).toBe(
    http(
      "POST PUT /a/{id}",
      `${m("POST", `${DEL}POST${DEL_}`)}${m("PUT", `${INS}PUT${INS_}`)} /a/${id("{id}")}`
    )
  );
  expect(chipped(`http#&quot;GET /a/${INS}b${INS_}&quot;`)).toBe(
    http("GET /a/b", `${m("GET")} /a/${INS}b${INS_}`)
  );
  // An answer is a value as any other: both, whole
  expect(chipped(`http#${DEL}409${DEL_}${INS}410${INS_}`)).toBe(
    [
      ["409 Conflict", "409", DEL, DEL_],
      ["410 Gone", "410", INS, INS_],
    ]
      .map(([says, v, on, off]) =>
        chip("http", says!, v!, `${on}${v}${off}`).replace(
          ">http#<",
          `>${on}http#${off}<`
        )
      )
      .join("")
  );
});

test("each kind of chip has its sign, the same in the app, on the site and in the plugin", () => {
  const read = (path: string) =>
    readFileSync(join(import.meta.dirname, "../../../..", path), "utf-8");
  const sheet = read("packages/look/marks.css");
  const mod = read("mod/view.tsx");
  const paths = (s = "") =>
    [...s.matchAll(/ d=['"]([^'"]+)/g)].map((x) => x[1]);
  const kinds = [...sheet.matchAll(/\.s-chip\[data-is="(\w+)"\]/g)].map(
    (x) => x[1]!
  );
  expect(kinds).toHaveLength(9);
  for (const kind of kinds) {
    // Code's is a reference's own, which no one writes
    expect(spans(`${kind}#x`)[0]!.kind).toBe(kind === "code" ? "text" : "chip");
    const rule = sheet.split(`data-is="${kind}"`)[1]!.split("}")[0];
    const drawn = new RegExp(`\\b${kind}: \`(.+)\``).exec(mod)?.[1];
    expect(paths(rule), kind).toEqual(paths(drawn));
  }
});

test("a bare reference in a doc's words is a chip as one in backticks is, one changed in part its words; in a PR's description it stays as written", () => {
  const code = (text: string, path: string, lead: string, value: string) =>
    `<span class="s-chip" role="button" tabindex="0" data-is="code" data-v="${text}" title="${text}" data-path="${path}"${text.includes("#") ? ` data-symbol="${value}"` : ""}>${as(lead)}${value}</span>`;
  const send = code("src/job.ts#send", "src/job.ts", "src/job.ts#", "send");
  expect(
    render("In (src/job.ts#send), `src/job.ts#send` and src/a_b.ts.")
  ).toBe(
    `<p>In (${send}), ${send} and ${code("src/a_b.ts", "src/a_b.ts", "src/", "a_b.ts")}.</p>\n`
  );
  expect(chipped(`${INS}by src/job.ts#send now${INS_}`, true)).toBe(
    `${INS}by ${INS_}${send.replace("src/job.ts#<", `${INS}src/job.ts#${INS_}<`).replace(">send<", `>${INS}send${INS_}<`)}${INS} now${INS_}`
  );
  const half = `src/job.ts#${DEL}send${DEL_}${INS}post${INS_}`;
  expect(chipped(half, true)).toBe(half);
  expect(prParts("In src/job.ts#send.")).toEqual([
    { html: "<p>In src/job.ts#send.</p>\n" },
  ]);
});
