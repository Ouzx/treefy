import { expect, test } from "vitest";

import { render } from "./md";
import { DEL, DEL_, INS, INS_, routed } from "./routes";

const m = (is: string) => `<span class="s-method" data-is="${is}">${is}</span>`;
const p = (html: string) => `<span class="s-route">${html}</span>`;
const id = (html: string) => `<span class="s-param">${html}</span>`;

test("a section's words have their methods and paths drawn, its code, links and tags left alone", () => {
  expect(render("PATCH /orders/{id}, or `GET /x`")).toBe(
    `<p>${m("PATCH")} ${p(`/orders/${id("{id}")}`)}, or <code>GET /x</code></p>\n`
  );
  expect(render("GET or POST **/sent** &lt;/b&gt;")).toContain(
    `<strong>${p("/sent")}</strong>`
  );
  expect(render("/users/<id> is one")).toContain(
    p(`/users/${id("&lt;id&gt;")}`)
  );
  expect(render("[the /orders page](https://example.com/orders)")).toContain(
    ">the /orders page</a>"
  );
  expect(render("and/or, DELETE the rows")).toBe(
    "<p>and/or, DELETE the rows</p>\n"
  );
});

test("a word that changed inside a path is still marked, no tag across another", () => {
  expect(routed(`PATCH /orders/${INS}status${INS_} now`)).toBe(
    `${m("PATCH")} ${p(`/orders/${INS}status${INS_}`)} now`
  );
  // One changed from the path on
  expect(routed(`see ${INS}/orders/:id is new${INS_}`)).toBe(
    `see ${p(`${INS}/orders/${INS_}${id(`${INS}:id${INS_}`)}`)}${INS} is new${INS_}`
  );
  // A method in place of another, and a path: each read for itself
  expect(routed(`${DEL}PATCH${DEL_}${INS}POST${INS_} /a`)).toBe(
    `${m("PATCH").replace(">PATCH<", `>${DEL}PATCH${DEL_}<`)}${m("POST").replace(">POST<", `>${INS}POST${INS_}<`)} ${p("/a")}`
  );
  // Marked from outside a tag: left as it is
  expect(routed(`${INS}<b>GET /a</b>${INS_}`)).toBe(
    `${INS}<b>${m("GET")} ${p("/a")}</b>${INS_}`
  );
});
