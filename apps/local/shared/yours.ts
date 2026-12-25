import { homedir } from "node:os";
import { join } from "node:path";

/** A file or a folder of treefy's own data on this computer, whatever the repo: how you use it, your time, your picture. */
export const yours = (...name: string[]) =>
  join(
    process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"),
    "treefy",
    ...name
  );
