import { atom, read, update } from "claude-code";
import type {
  EngineInterface,
  Register,
  RenderElement,
  RenderSurface,
} from "claude-code";

import { blocks, isTree } from "../packages/core/src";
import { asks, handOver } from "./guard";
import { draw, open, PANE, scroll } from "./pane";
import { source, START, view } from "./view";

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

export const register: Register = (on) => {
  // Where code references resolve. Only the terminal opens `file:` links; remote surfaces take `https:` alone.
  let cwd: string | undefined;
  on("session.start", async ($, e, next) => {
    cwd = e.cwd;
    await $.command.register({
      name: "treefy-review",
      description:
        "Review a change beside the flows that explain it: a branch, a worktree or a commit",
      argumentHint: "[branch | worktree | commit]",
    });
    return next(e);
  });

  // The review pane: /treefy-review opens it; each of its columns scrolls by itself, so the pane's own window stays still.
  on("command.run", { command: "treefy-review" }, async ($, e) => ({
    text: await open($, e.args.trim() || undefined),
  }));
  on("ui.render", { component: "Pane", requestId: PANE }, ($, e) =>
    draw($, e)
  ).catch(($, e, next) => {
    // A drawing that fails says why: with nothing drawn, the engine would close the pane
    const { Text } = $.ui.resolve(e);
    return (
      <Text color="warning">
        treefy: the review pane failed to draw:{" "}
        {next.error.message ?? next.error.kind}
      </Text>
    );
  });
  on(
    "ui.scroll",
    { requestId: PANE },
    async ($, e) => (await scroll($, e), {})
  );

  // Before an edit: what the file's flow hands over, found while the edit waits, and said once per file
  const found = new Map<string, ReturnType<typeof handOver>>();
  const told = new Set<string>();
  // The repos with tree docs whose files changed since a stop last checked them
  const changed = new Set<string>();
  on(
    "tool.call",
    { tool: /^(Edit|MultiEdit|Write|NotebookEdit)$/ },
    async ($, e, next) => {
      const file =
        "notebook_path" in e
          ? e.notebook_path
          : "file_path" in e
            ? e.file_path
            : undefined;
      if (typeof file !== "string") {
        return next(e);
      }
      if (!found.has(file)) {
        found.set(
          file,
          handOver($, file).catch(() => ({}))
        );
      }
      const ran = await next(e);
      // A refused edit changed nothing, and its result can carry nothing: the next try says it
      if (ran.deny !== undefined) {
        return ran;
      }
      const { root, note } = await found.get(file)!;
      if (root && !ran.isError) {
        changed.add(root);
      }
      if (!note || told.has(file)) {
        return ran;
      }
      told.add(file);
      return { ...ran, context: [...(ran.context ?? []), note] };
    }
  );

  // Before a stop after changes: their open flags, and a tour on a branch, hold it once
  on("classic.Stop", async ($, e, next) => {
    // Never twice in a row: the stop that follows a block goes through
    if (e.stop_hook_active || !changed.size) {
      return next(e);
    }
    const roots = [...changed];
    changed.clear();
    const said = (await Promise.all(roots.map((root) => asks($, root)))).flat();
    const r = await next(e);
    // Another hook's reason stays, ours after it
    return said.length
      ? { ...r, block: [r.block, ...said].filter(Boolean).join("\n\n") }
      : r;
  });
  // A /clear goes on under a new session, with no session.start: what this one was told and changed ends with it
  on("session.end", ($, e, next) => {
    for (const set of [found, told, changed]) {
      set.clear();
    }
    return next(e);
  });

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
    if (failed.has(e.requestId) || !list.some((p) => p.tree)) {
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
      const block = {
        src: p.text,
        k,
        ...(e.surface === "terminal" && cwd !== undefined && { cwd }),
      };
      if (e.surface === "terminal" && e.viewport?.isFullscreen === false) {
        // The main screen reports no clicks, so nothing there could open a folded line: the text view, unfolded.
        out.push(source($.ui.resolve(e), p.text));
      } else if (e.surface === "terminal" || e.surface === "desktop") {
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
