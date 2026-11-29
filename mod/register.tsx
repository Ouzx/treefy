import { atom, read, update } from "claude-code";
import type {
  EngineInterface,
  Register,
  RenderElement,
  RenderSurface,
} from "claude-code";

import { blocks, isTree } from "../packages/core/src";
import { START, view } from "./view";

const VIEWS = { plugin: "treefy", key: "views" } as const;

/**
 * Opens the treefy app at the change `treefy review` reads in the session's folder: the installed treefy, found on the PATH or
 * where its installer puts it, started in the background so it outlives the session, or handed the repo when it already runs.
 * Exit 127 when there's none. Its output goes nowhere, so the call returns at once.
 */
export const REVIEW = `for t in treefy "$HOME/.local/bin/treefy"; do
  if command -v "$t" >/dev/null 2>&1; then nohup "$t" app --review >/dev/null 2>&1 & exit 0; fi
done
exit 127`;

/** Review in treefy: the app at this session's change, or how to install it. */
async function reviewIn($: EngineInterface) {
  const done = await $.process.run(["sh", "-c", REVIEW]).catch(() => undefined);
  $.ui.toast(
    done?.exitCode === 0
      ? "Opening the change in treefy…"
      : "treefy isn't installed: install it with curl -fsSL https://treefy.ouzx.me/install.sh | sh"
  );
}

/** Puts a tree's text on the clipboard of the surface it is drawn on, and says how that went. */
async function copy($: EngineInterface, text: string, surface: RenderSurface) {
  const done = await $.ui.copy({ text, surface });
  $.ui.toast(
    done.isCopied
      ? "Copied the tree as plain text"
      : `The tree was not copied: ${done.reason}`
  );
}

/** A reply's markdown in parts: the prose, and each closed fence that holds a tree, cut as CommonMark cuts them. */
function parts(md: string) {
  const out: { text: string; tree?: true }[] = [];
  let prose: string[] = [];
  const flush = () => {
    const text = prose
      .join("\n")
      .replace(/^(?:[ \t]*\n)+/, "")
      .trimEnd();
    if (text) {
      out.push({ text });
    }
    prose = [];
  };
  for (const block of blocks(md)) {
    if (block.code !== undefined && isTree(block.code)) {
      flush();
      out.push({ text: block.code, tree: true });
    } else {
      prose.push(block.source);
    }
  }
  flush();
  return out;
}

// treefy in Claude's apps: each tree in a reply drawn as a view to fold, search and copy, on the desktop and the phone, its
// state in `$.state`, one per block. The terminal and the editors keep the text, as Claude draws it.
export const register: Register = (on) => {
  on("ui.render", { component: "AssistantMessage" }, async ($, e, next) => {
    const list = parts(e.props.text);
    if (
      (e.surface !== "desktop" && e.surface !== "mobile") ||
      !list.some((p) => p.tree)
    ) {
      return next(e);
    }
    const els = $.ui.resolve(e);
    const out: RenderElement[] = [];
    let n = 0;
    for (const [i, p] of list.entries()) {
      if (!p.tree) {
        out.push(
          await next({
            ...e,
            props: {
              ...e.props,
              text: p.text,
              isFirstOfReply: e.props.isFirstOfReply && i === 0,
            },
          })
        );
        continue;
      }
      const k = `t${n++}`;
      const ref = atom({ ...VIEWS, id: `${e.requestId}/${k}` }, START);
      const s = await read($, ref);
      out.push(
        view(
          els,
          { src: p.text, k, columns: e.viewport?.columns },
          s,
          (fn) => void update($, ref, fn),
          (text) => copy($, text, e.surface),
          // The desktop alone: on the phone it would open a window on the computer
          e.surface === "desktop" ? () => reviewIn($) : undefined
        )
      );
    }
    const { Box } = els;
    return <Box flexDirection="column">{out}</Box>;
    // A view the engine refuses (a control character in a tree, say) draws the reply as it came, whole:
    // replaying `next` would keep only its last part.
  }).catch(() => ({ type: "engine", ref: 0 }));
};
