/** The legend's places: what every page shows, then each page's own, in the views' order (modules/help/Legend.tsx). */
export const PLACES = [
  { value: "all", label: "Everywhere" },
  { value: "overview", label: "Overview" },
  { value: "queue", label: "Queue" },
  { value: "review", label: "Review" },
  { value: "wizard", label: "Wizard" },
  { value: "prs", label: "PRs" },
  { value: "files", label: "Files" },
  { value: "docs", label: "Docs" },
] as const;
export type Place = (typeof PLACES)[number]["value"];

/** The legend's place of a page: its own, Review's for Diff, whose cards are Review's, the Wizard's for Review+, which walks its steps, else everywhere's (a drawn tree's page). */
export const placeOf = (view: string): Place =>
  view === "diff"
    ? "review"
    : view === "plus"
      ? "wizard"
      : (PLACES.find((p) => p.value === view && p.value !== "all")?.value ??
        "all");
