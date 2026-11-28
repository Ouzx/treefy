import type { Review } from "@treefy/core";
import { describe, expect, test } from "vitest";

import { changeMark, units } from "./marks";

describe("units: what there is to review in a change, as marks", () => {
  test("each code change by its mark, with its file and lines: what a mark remembers, so a later round shows what moved since", () => {
    const lines = ["-a", "+b"];
    const r: Review = {
      target: { kind: "branch", name: "x" },
      repos: [],
      docs: [],
      links: [],
      flags: [],
      files: [
        {
          path: "src/a.ts",
          status: "modified",
          hunks: [
            { old: 1, oldLines: 1, new: 1, newLines: 1, context: "", lines },
          ],
        },
      ],
    };
    const u = units(r, []);
    const key = changeMark(r.files[0]!, 0);
    expect(u.all).toEqual([key]);
    expect(u.lines.get(key)).toEqual({ file: "src/a.ts", lines });
  });
});
