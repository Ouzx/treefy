import { signal } from "@preact/signals";
import { useEffect, useLayoutEffect, useMemo, useState } from "preact/hooks";

import { Empty, Seg } from "../../shared/bits";
import { sideIn } from "../../shared/files";
import { FileTree } from "../../shared/FileTree";
import { Code, FileIcon, Search } from "../../shared/icons";
import { inField, which } from "../../shared/keys";
import { walk } from "../../shared/Modal";
import { codeOf, useRepoFiles } from "../../shared/named";
import { SideLine } from "../../shared/SideLine";
import { readSince } from "../../shared/text";
import { tip as keyTip } from "../../shared/Tip";
import { model } from "../../shared/tree";
import { fuzzy } from "../../shared/util";
import {
  fill,
  go,
  loadReview,
  patch,
  project,
  reviews,
  route,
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
  useLayoutEffect(() => {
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

export function Files() {
  const p = project.value!;
  const r = route.value;
  const review = r.entry ? reviews.value.get(r.entry) : undefined;
  useEffect(() => {
    if (r.entry) {
      loadReview(r.entry).catch(() => {});
    }
  }, [r.entry]);
  const changed = useMemo(
    () => new Set(review?.files.map((f) => f.path) ?? []),
    [review]
  );
  // The whole repo, once the server lists it; a snapshot holds only the files its docs name and the ones changed
  const repoFiles = useRepoFiles();
  const all = useMemo(() => {
    const own =
      repoFiles?.files ??
      p.catalog.flows.flatMap((f) =>
        [...model(f.tree).byId.values()].flatMap((n) =>
          codeOf(f.path, n).map((pl) => pl.path)
        )
      );
    return [...new Set([...own, ...changed])].sort();
  }, [p, repoFiles, changed]);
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
  // With none asked for, the change's first, filled in with the side that has it, as on disk it may not be there: what's pressed from
  // there on, a symbol of its outline say, goes on from both
  const first = [...changed].sort()[0];
  useLayoutEffect(() => {
    if (!r.file && first) {
      fill({ file: first, side: sideIn(review?.files, first) });
    }
  }, [r.file, first]);
  // Else the repo's own words on what it is, its readme or its root tree
  const path =
    r.file ??
    first ??
    all.find((x) => /^readme\.md$/i.test(x)) ??
    p.catalog.root ??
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
              {repoFiles?.cut && (
                <p class="faint">
                  The first {repoFiles.files.size.toLocaleString()} files alone.
                </p>
              )}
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
                shown={[...changed]}
                onPick={open}
                side={(f) =>
                  changed.has(f) && (
                    <span class="dot green" title="Changed in this review" />
                  )
                }
              />
            </div>
          </>
        ) : (
          <SearchPane />
        )}
      </aside>
      <SideLine name="tree" keys />
      {path ? (
        <Viewer
          key={`${path}|${r.entry ?? ""}|${r.side ?? ""}`}
          path={path}
          line={r.line}
          to={r.to}
          symbol={r.symbol}
          files={all}
          onFile={open}
        />
      ) : (
        <Empty icon={<FileIcon />} title="No files to show" />
      )}
    </div>
  );
}
