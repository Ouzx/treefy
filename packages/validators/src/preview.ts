import { z } from "zod";

/**
 * A sample repo the preview holds a snapshot of, as `/try/<sample>` names it: the snapshot's name in R2 (`previews/<sample>.html`).
 * The samples are whatever was uploaded, so a new one needs no code; the name stays a plain path segment, and fits an event's detail.
 */
export const previewSampleSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]*$/u)
  .max(64);
