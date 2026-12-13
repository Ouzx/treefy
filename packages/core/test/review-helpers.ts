import type { Review } from "../src";
import { repo, t } from "./fixture";

export const JOB = t(
  "export function pick(slots: number[]) {",
  "  return slots[0]",
  "}",
  "",
  "export function send(batch: string[]) {",
  "  for (const file of batch) upload(file)",
  "  return batch.length",
  "}",
  ""
);
/** The upload job's tree doc, with these nodes under its root. */
export const doc = (...kids: string[]) =>
  t("# Uploads", "", "```text", "Upload job (src/job.ts)", ...kids, "```", "");
export const NODES = [
  "├── 1. pick the batch → src/job.ts#pick",
  "└── 2. send it → src/job.ts#send",
];
export const base = () =>
  repo({ "src/job.ts": JOB, "docs/job.md": doc(...NODES) });
export const SEND = JOB.replace(
  "return batch.length",
  "return batch.length > 0"
);
export const flags = (r: Review, kind?: string) =>
  r.flags.filter((f) => !kind || f.kind === kind).map((f) => f.text);
