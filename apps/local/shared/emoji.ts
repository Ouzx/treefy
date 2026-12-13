// GitHub's emoji names, its unicode ones only: `gh api emojis`, each picture's file name read as its code points
import EMOJI from "./emojis.json";

const MAP: Record<string, string> = EMOJI;

/** Text with GitHub's :shortcodes: as their emoji, as GitHub shows a commit's subject or a PR's title; a name it doesn't know stays as written. */
export const emojify = (s: string) =>
  s.replaceAll(/:([a-z0-9_+-]+):/g, (m, k: string) => MAP[k] ?? m);
