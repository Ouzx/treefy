import type { Definition } from "@treefy/core";
import { Fragment } from "preact";
import { useMemo, useState } from "preact/hooks";

import { ChevronRight, PathIcon } from "./icons";
import { Menu } from "./Menu";

/** A symbol's kind as a letter in a colored tile, as an outline marks it: a class, a function, a value, a type, a heading. */
export const Kind = ({ kind }: { kind: string }) => {
  const k =
    /class|interface|struct|enum|trait|impl|object|record|module|namespace/.test(
      kind
    )
      ? "c"
      : kind === "heading"
        ? "h"
        : kind === "field" || /const|let|var|val/.test(kind)
          ? "v"
          : kind === "type"
            ? "t"
            : "f";
  return (
    <span class={`sym-k ${k}`} title={kind} aria-hidden="true">
      {{ c: "C", h: "#", v: "v", t: "T", f: "ƒ" }[k]}
    </span>
  );
};

/**
 * Where a file's lines are, as VS Code's breadcrumbs say it: its folders, its name, then the symbols around the line in view.
 * Each crumb is a menu of what's beside it: a folder's or the file's the folder they're in, a symbol's the symbols of its level.
 */
export function Crumbs({
  path,
  files,
  outline,
  around,
  onFile,
  onSymbol,
}: {
  path: string;
  files: readonly string[];
  outline: Definition[];
  around: Definition[];
  onFile: (path: string) => void;
  onSymbol: (s: Definition) => void;
}) {
  const parts = path.split("/");
  const up = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf(".")));
  return (
    <nav class="bc" aria-label="Where these lines are">
      {parts.map((part, i) => (
        <Fragment key={i}>
          {i > 0 && <ChevronRight size={12} class="bc-sep" />}
          <Menu
            name="beside"
            label={`What is beside ${part}`}
            trigger={(open) => (
              <button
                type="button"
                class={`bc-i ${i === parts.length - 1 ? "file" : ""} ${open ? "on" : ""}`}
              >
                {i === parts.length - 1 && <PathIcon path={path} size={14} />}
                {part}
              </button>
            )}
          >
            {(close) => (
              <Folder
                dir={parts.slice(0, i).join("/")}
                files={files}
                current={path}
                onPick={(f) => (close(), onFile(f))}
              />
            )}
          </Menu>
        </Fragment>
      ))}
      {around.map((s) => (
        <Fragment key={s.path}>
          <ChevronRight size={12} class="bc-sep" />
          <Menu
            name="symbols"
            label={`The symbols beside ${s.name}`}
            trigger={(open) => (
              <button type="button" class={`bc-i sym ${open ? "on" : ""}`}>
                <Kind kind={s.kind} />
                {s.name}
              </button>
            )}
          >
            {(close) =>
              outline
                .filter(
                  (x) =>
                    x.depth === s.depth &&
                    (s.kind === "heading" || up(x.path) === up(s.path))
                )
                .map((x) => (
                  <button
                    type="button"
                    key={`${x.path}:${x.line}`}
                    class={`mi ${x.path === s.path ? "on" : ""}`}
                    onClick={() => (close(), onSymbol(x))}
                  >
                    <Kind kind={x.kind} />
                    <span class="mono" style={{ fontSize: "var(--text-md)" }}>
                      {x.name}
                    </span>
                    <span
                      class="faint num"
                      style={{ fontSize: "var(--text-sm)" }}
                    >
                      {x.line}
                    </span>
                  </button>
                ))
            }
          </Menu>
        </Fragment>
      ))}
    </nav>
  );
}

/** A folder's folders and files, as a crumb's menu lists them: a folder opens in place, a file opens in the viewer. */
function Folder({
  dir: start,
  files,
  current,
  onPick,
}: {
  dir: string;
  files: readonly string[];
  current: string;
  onPick: (path: string) => void;
}) {
  const [dir, setDir] = useState(start);
  const pre = dir ? `${dir}/` : "";
  const { dirs, list } = useMemo(() => {
    const dirs = new Set<string>();
    const list: string[] = [];
    for (const f of files) {
      if (!f.startsWith(pre)) {
        continue;
      }
      const i = f.indexOf("/", pre.length);
      if (i === -1) {
        list.push(f);
      } else {
        dirs.add(f.slice(0, i));
      }
    }
    return { dirs: [...dirs].sort(), list: list.sort() };
  }, [files, pre]);
  return (
    <>
      <div class="mg mono">{dir || "the repo"}</div>
      {dir && (
        <button
          type="button"
          class="mi"
          onClick={() =>
            setDir(dir.slice(0, Math.max(0, dir.lastIndexOf("/"))))
          }
        >
          <span />
          <span class="faint">..</span>
          <span />
        </button>
      )}
      {dirs.map((d) => (
        <button
          type="button"
          key={d}
          class={`mi ${current.startsWith(`${d}/`) ? "on" : ""}`}
          onClick={() => setDir(d)}
        >
          <PathIcon path={d} folder />
          <span>{d.slice(pre.length)}</span>
          <ChevronRight size={13} />
        </button>
      ))}
      {list.map((f) => (
        <button
          type="button"
          key={f}
          class={`mi ${f === current ? "on" : ""}`}
          onClick={() => onPick(f)}
        >
          <PathIcon path={f} />
          <span>{f.slice(pre.length)}</span>
          <span />
        </button>
      ))}
    </>
  );
}
