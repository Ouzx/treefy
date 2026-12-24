import { spawn } from "node:child_process";
import { homedir } from "node:os";

import { apart } from "../app/share";

/** Runs a program, its exit code and what it printed; undefined when there is no such program. */
const ran = (cmd: string, args: string[]) =>
  new Promise<{ code: number | null; out: string } | undefined>((done) => {
    const p = spawn(...apart(cmd, args), {
      stdio: ["ignore", "pipe", "ignore"],
    });
    let out = "";
    p.stdout.on("data", (c: Buffer) => (out += c));
    p.on("error", () => done(undefined));
    p.on("close", (code) => done({ code, out }));
  });

/** The OS's own folder dialog, which the local server opens: the folder picked, else undefined when it was closed. */
export async function pickFolder(): Promise<string | undefined> {
  const title = "Connect a folder to treefy";
  const asks: [string, string[]][] =
    process.platform === "darwin"
      ? [
          [
            "osascript",
            ["-e", `POSIX path of (choose folder with prompt "${title}")`],
          ],
        ]
      : process.platform === "win32"
        ? [
            [
              "powershell",
              [
                "-NoProfile",
                "-STA",
                "-Command",
                `[Console]::OutputEncoding = [Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = "${title}"; if ($d.ShowDialog() -eq "OK") { $d.SelectedPath }`,
              ],
            ],
          ]
        : [
            ["zenity", ["--file-selection", "--directory", `--title=${title}`]],
            ["kdialog", ["--getexistingdirectory", homedir()]],
          ];
  for (const [cmd, args] of asks) {
    const r = await ran(cmd, args);
    if (!r) {
      continue;
    }
    const out = r.out.trim();
    return r.code === 0 && out ? out.replace(/(.)\/$/, "$1") : undefined;
  }
  throw new Error("no folder dialog here");
}
