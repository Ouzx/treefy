import { t } from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import { start, fixture } from "../../shared/fixture";

describe("projects", () => {
  test("POST /api/draw keeps a tree's text for the run, the newest 50, and gives its id, one id for one text; GET /api/draw gives it back; JSON only, a tree, at most 1 MB", async () => {
    const { send } = await start(fixture());
    const draw = (
      body: unknown,
      headers: Record<string, string> = { "content-type": "application/json" }
    ) => send("POST", "/api/draw", JSON.stringify(body), headers);
    const tree = t("```tree Why uploads retry", "Root", "└── a", "```");
    const { id } = await (await draw({ text: tree })).json();
    expect(id).toMatch(/^[\w-]{16}$/);
    expect(await (await draw({ text: tree })).json()).toEqual({ id });
    expect(await (await send("GET", `/api/draw?id=${id}`)).json()).toEqual({
      text: tree,
    });
    const gone = await send("GET", "/api/draw?id=nope");
    expect([gone.status, (await gone.json()).error]).toEqual([
      404,
      "no tree nope: treefy keeps a tree only while it runs",
    ]);
    expect((await draw({ text: tree }, {})).status).toBe(415);
    for (const body of [{ text: "just words" }, { text: 7 }, {}]) {
      expect((await draw(body)).status).toBe(400);
    }
    expect(
      (await draw({ text: `${tree}\n${"x".repeat(1024 * 1024)}` })).status
    ).toBe(413);
    expect(
      (
        await send("GET", `/api/draw?id=${id}`, undefined, {
          authorization: "",
        })
      ).status
    ).toBe(401);
    // The newest 50: the first one drawn again moved to the end, so the 51st after it pushes out the next oldest
    const ids: string[] = [];
    for (let i = 0; i < 50; i++) {
      ids.push(
        (await (await draw({ text: t(`Root ${i}`, "└── a") })).json()).id
      );
    }
    expect((await send("GET", `/api/draw?id=${id}`)).status).toBe(404);
    expect((await send("GET", `/api/draw?id=${ids[0]}`)).status).toBe(200);
  });
});
