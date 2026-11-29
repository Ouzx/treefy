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

// treefy in Claude's apps: each tree in a reply drawn as a view to fold, search and copy, on the desktop and the phone. The
// terminal and the editors keep the text, as Claude draws it.
export const register: Register = (on) => {
  // A reply whose view failed on its surface draws as the plain text it is.
  const failed = new Set<string>();
  on("ui.fault", ($, e, next) => {
    failed.add(e.requestId);
    return next(e);
  });

  // A Client's Copy: its post carries the text, which came from code, so only a string is taken.
  on("ui.message", async ($, e, next) => {
    const { copy: text } = (e.data ?? {}) as { copy?: unknown };
    if (typeof text === "string") {
      await copy($, text, e.surface);
    }
    return next(e);
  });

  on("ui.render", { component: "AssistantMessage" }, async ($, e, next) => {
    const list = parts(e.props.text);
    if (
      (e.surface !== "desktop" && e.surface !== "mobile") ||
      failed.has(e.requestId) ||
      !list.some((p) => p.tree)
    ) {
      return next(e);
    }
    const out: RenderElement[] = [];
    let n = 0;
    for (const [i, p] of list.entries()) {
      const k = `t${n}`;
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
      n++;
      const block = { src: p.text, k };
      if (e.surface === "desktop") {
        const { Client } = $.ui.resolve(e);
        out.push(<Client key={k} module="./client.tsx" props={block} />);
      } else {
        const ref = atom({ ...VIEWS, id: `${e.requestId}/${k}` }, START);
        const s = await read($, ref);
        out.push(
          view(
            $.ui.resolve(e),
            block,
            s,
            (fn) => void update($, ref, fn),
            (text) => copy($, text, e.surface)
          )
        );
      }
    }
    const { Box } = $.ui.resolve(e);
    return <Box flexDirection="column">{out}</Box>;
    // A view the engine refuses (a control character in a tree, say) draws the reply as it came, whole:
    // replaying `next` would keep only its last part.
  }).catch(() => ({ type: "engine", ref: 0 }));
};
