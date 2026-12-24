import { signal } from "@preact/signals";
import { useEffect, useMemo, useState } from "preact/hooks";

import { Empty, Seg } from "../../shared/bits";
import { placeIn } from "../../shared/derive";
import { sideIn } from "../../shared/files";
import type { Naming } from "../../shared/FileSide";
import { FileTree } from "../../shared/FileTree";
import { Code, FileIcon, Search } from "../../shared/icons";
import { inField, which } from "../../shared/keys";
import { walk } from "../../shared/Modal";
import { SideLine } from "../../shared/SideLine";
import { readSince } from "../../shared/text";
import { tip as keyTip } from "../../shared/Tip";
import { model, places } from "../../shared/tree";
import { fuzzy, plural } from "../../shared/util";
import {
  go,
  loadReview,
  name,
  patch,
  project,
  reviews,
  route,
  src,
} from "../../store";
import { SearchPane } from "./Search";
import { Viewer } from "./Viewer";

/** `t`, as GitHub's: Files' filter, picked, the sidebar listing files. */
export function filterFiles() {
  const r = route.value;
  if (r.view !== "files") {
    go({ view: "files", entry: r.entry });
  } else if (r.find !== undefined) {
    patch({ find: undefined });
  }
  requestAnimationFrame(() =>
    document.querySelector<HTMLInputElement>(".files-filter")?.select()
  );
}

/**
 * Files' moving keys: Q and E switch the sidebar between the files and the search; W, A, S and D walk the files' tree, from the file
 * open, or the first, once the tree isn't focused yet; in the search, W and S walk its hits. With the focus in the outline or the
 * history beside the file, W and S walk that, D opens what's picked in it, and A goes back to the files.
 */
function FilesKeys() {
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (inField(e) || document.querySelector(".scrim, :popover-open")) {
        return;
      }
      const k = which(e, ["prevTab", "nextTab", "up", "down", "out", "in"]);
      const tree = document.querySelector<HTMLElement>(".split2 .xtree");
      const hits = document.querySelector(".split2 .sx-body");
      const at = document.activeElement as HTMLElement | null;
      const beside = at?.closest(".vside");
      if (!k || (k !== "prevTab" && k !== "nextTab" && !tree && !hits)) {
        return;
      }
      e.preventDefault();
      if (k === "prevTab" || k === "nextTab") {
        const r = route.value;
        patch({ find: r.find === undefined ? "" : undefined });
      } else if (beside && k === "in") {
        at!.click();
      } else if (beside && k !== "out") {
        walk(
          [...beside.querySelectorAll<HTMLElement>(".ol-b, .hx-c")],
          k === "down"
        );
      } else if (hits) {
        if (k === "up" || k === "down") {
          walk([...hits.querySelectorAll<HTMLElement>("button")], k === "down");
        }
      } else if (!tree!.contains(at)) {
        tree!
          .querySelector<HTMLElement>(
            "[data-path][aria-selected=true], [data-path]"
          )
          ?.focus();
      }
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  }, []);
  return null;
}

/** Whether Files shows who last changed each line: its key flips it, for every file, until the page reloads. */
export const blameOn = signal(false);

/** The repo's files as the server last listed them, by project: shown at once, and read again each time Files opens. */
const repoFiles = signal<
  { name: string; files: string[]; cut: boolean } | undefined
>(undefined);
function useRepoFiles() {
  const at = name.value;
  useEffect(() => {
    src.value
      .files?.(at)
      .then((l) => name.value === at && (repoFiles.value = { name: at, ...l }))
      .catch(() => {});
  }, [at]);
  return repoFiles.value?.name === at ? repoFiles.value : undefined;
}

export function Files() {
  const p = project.value!;
  const r = route.value;
  const review = r.entry ? reviews.value.get(r.entry) : undefined;
  useEffect(() => {
    if (r.entry) {
      loadReview(r.entry).catch(() => {});
    }
  }, [r.entry]);
  // The whole repo, once the server lists it; a snapshot holds only the files named and changed
  const repoFiles = useRepoFiles();
  const onDisk = useMemo(() => new Set(repoFiles?.files), [repoFiles]);
  const named = useMemo(() => {
    const map = new Map<string, Naming[]>();
    for (const f of p.catalog.flows) {
      const m = model(f.tree);
      for (const [id, n] of m.byId) {
        for (const pl of places(n)) {
          const at = placeIn(onDisk, f.path, pl.path);
          const list = map.get(at) ?? [];
          list.push({
            doc: f.path,
            title: f.title,
            id,
            node: m.names.get(id) ?? id,
            symbol: pl.symbol,
            line: pl.line,
          });
          map.set(at, list);
        }
      }
    }
    return map;
  }, [p, onDisk]);
  const changed = new Set(review?.files.map((f) => f.path) ?? []);
  const known = useMemo(
    () => [...new Set([...named.keys(), ...changed])].sort(),
    [named, review]
  );
  const all = useMemo(
    () =>
      repoFiles ? [...new Set([...repoFiles.files, ...known])].sort() : known,
    [repoFiles, known]
  );
  const [q, setQ] = useState("");
  // Filtering a whole repo keeps the best matches, a few hundred, in the tree's order
  const list = useMemo(() => {
    const s = q.trim();
    if (!s) {
      return all;
    }
    const hits = all.flatMap((x) => {
      const m = fuzzy(s, x);
      return m ? [{ x, score: m.score }] : [];
    });
    return hits.length > 400
      ? hits
          .sort((a, b) => b.score - a.score)
          .slice(0, 400)
          .map((h) => h.x)
      : hits.map((h) => h.x);
  }, [q, all]);
  const path =
    r.file ??
    known.find((x) => onDisk.has(x) || changed.has(x)) ??
    known[0] ??
    all[0];
  // A phone shows the files or the file, one at a time; a file opened, from the list or anywhere, shows the file
  const [mobile, setMobile] = useState<"list" | "file">("file");
  useEffect(() => setMobile("file"), [r.file, r.line, r.symbol]);
  // A file opens on the side of the review it's in, else in the working tree
  const open = (f: string) => {
    // The file already open, picked again from the list, shows it all the same
    setMobile("file");
    go({
      ...r,
      view: "files",
      file: f,
      line: undefined,
      symbol: undefined,
      side: changed.has(f) ? sideIn(review?.files, f, r.side) : undefined,
    });
  };
  return (
    <div class="split2" data-mobile={mobile}>
      <FilesKeys />
      <div class="mbar">
        <Seg
          value={mobile}
          onChange={setMobile}
          options={[
            { value: "list", label: "Files" },
            { value: "file", label: path?.split("/").at(-1) ?? "The file" },
          ]}
        />
      </div>
      <aside class="side">
        {/* The sidebar lists the files, or searches the code, as VS Code's explorer and search views */}
        <div
          class="sx-mode"
          {...keyTip("The files, or the search", "prevTab", "nextTab")}
        >
          <Seg
            value={r.find === undefined ? "files" : "search"}
            onChange={(v) =>
              patch({ find: v === "search" ? (r.find ?? "") : undefined })
            }
            options={[
              {
                value: "files",
                label: (
                  <>
                    <Code size={13} /> Files
                  </>
                ),
              },
              {
                value: "search",
                label: (
                  <>
                    <Search size={13} /> Search
                  </>
                ),
              },
            ]}
          />
        </div>
        {r.find === undefined ? (
          <>
            <div class="sh">
              <div class="muted" style={{ fontSize: "var(--text-md)" }}>
                {repoFiles
                  ? `Every file in the repo${repoFiles.cut ? `, the first ${repoFiles.files.length.toLocaleString()}` : ""}; the ones no tree doc names are shaded${review ? ", and a dot marks what this change touches" : ""}.`
                  : `The files tree docs name${review ? ", and the ones this change touches" : ""}.`}
              </div>
              <div
                style={{ position: "relative" }}
                {...keyTip("Filter the files", "filter")}
              >
                <span
                  style={{
                    position: "absolute",
                    left: "10px",
                    top: "9px",
                    color: "var(--fg-3)",
                  }}
                >
                  <Search size={15} />
                </span>
                <input
                  class="input files-filter"
                  style={{ paddingLeft: "32px" }}
                  placeholder="Filter"
                  value={q}
                  onInput={(e) => setQ(e.currentTarget.value)}
                  aria-label="Filter the files"
                />
              </div>
            </div>
            <div
              class="body"
              onPointerOver={(e) => {
                const f = (e.target as Element).closest<HTMLElement>(".xr.file")
                  ?.dataset.path;
                if (f) {
                  const side = sideIn(review?.files, f, r.side);
                  void readSince(
                    f,
                    changed.has(f) && r.entry && side
                      ? { entry: r.entry, side }
                      : undefined
                  );
                }
              }}
            >
              <FileTree
                key={repoFiles ? "repo" : "named"}
                paths={list}
                current={path}
                all={!!q.trim()}
                folded={!!repoFiles}
                shown={known}
                rowClass={(f) => (repoFiles && !named.has(f) ? "unnamed" : "")}
                onPick={open}
                side={(f) => (
                  <>
                    {changed.has(f) && (
                      <span class="dot green" title="Changed in this review" />
                    )}
                    {named.has(f) && (
                      <span
                        class="n"
                        title={`Named by ${plural(named.get(f)!.length, "node")}`}
                      >
                        {named.get(f)!.length}
                      </span>
                    )}
                  </>
                )}
              />
            </div>
          </>
        ) : (
          <SearchPane named={named} />
        )}
      </aside>
      <SideLine name="tree" keys />
      {path ? (
        <Viewer
          key={`${path}|${r.entry ?? ""}|${r.side ?? ""}`}
          path={path}
          names={named.get(path) ?? []}
          line={r.line}
          to={r.to}
          symbol={r.symbol}
          files={all}
          onFile={open}
        />
      ) : (
        <Empty icon={<FileIcon />} title="No files to show">
          No tree doc names a file yet. Code references look like
          src/job.ts#retry.
        </Empty>
      )}
    </div>
  );
}
