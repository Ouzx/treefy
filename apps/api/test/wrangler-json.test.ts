import { describe, expect, it } from "vitest";

import { parseWranglerJson } from "../scripts/wrangler-json.ts";

const json = `[
  {
    "results": [
      {
        "Total queries executed": 1,
        "Rows read": 0,
        "Rows written": 0,
        "Database size (MB)": "0.95"
      }
    ],
    "success": true
  }
]
`;
const expected = [
  {
    results: [
      {
        "Database size (MB)": "0.95",
        "Rows read": 0,
        "Rows written": 0,
        "Total queries executed": 1,
      },
    ],
    success: true,
  },
];

describe(parseWranglerJson, () => {
  it("skips the upload progress `--remote --file` prints first", () => {
    const progress = [
      "├ Checking if file needs uploading",
      "│",
      "├ 🌀 Uploading 0123abcd.sql",
      "│ 🌀 Uploading complete.",
      "│",
    ].join("\n");
    expect(parseWranglerJson(`${progress}\n${json}`)).toStrictEqual(expected);
  });

  it("reads the plain output of a local run", () => {
    expect(parseWranglerJson(json)).toStrictEqual(expected);
  });

  it("still throws when there is no JSON", () => {
    expect(() =>
      parseWranglerJson("├ Checking if file needs uploading\n│\n")
    ).toThrow("No JSON in Wrangler's output");
    expect(() => parseWranglerJson("")).toThrow("No JSON");
  });
});
