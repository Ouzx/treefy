import { atom, read, update } from "claude-code";
import type { EngineInterface, Register, RenderElement } from "claude-code";

import { blocks, isTree } from "../packages/core/src";
import {
  endedIn,
  ENDS,
  handOver,
  leftAsk,
  notesAtStart,
  refusal,
} from "./guard";
import { ROOM, START, view } from "./view";

const VIEWS = { plugin: "treefy", key: "views" } as const;

/**
 * Draws a tree on a page of its own in the treefy app: the installed treefy, found on the PATH or where its installer puts it, given
 * the tree on its input and started in the background, so the app it starts when none runs outlives the session. Exit 126 when that
 * treefy is too old to draw (its usage names no treefy draw), 127 when there's none. Its output goes nowhere, so the call returns at
 * once; its input is kept as fd 3, as sh gives a job in the background /dev/null for its own.
 */
export const DRAW = `for t in treefy "$HOME/.local/bin/treefy"; do
  if command -v "$t" >/dev/null 2>&1; then
    "$t" </dev/null 2>&1 | grep -q "treefy draw" || exit 126
    exec 3<&0
    nohup "$t" draw <&3 >/dev/null 2>&1 &
    exit 0
  fi
done
exit 127`;

const INSTALL = "curl -fsSL https://treefy.ouzx.me/install.sh | sh";

/** Open in treefy: the tree on a page of its own in the app, or how to install or update treefy. */
async function openIn($: EngineInterface, src: string) {
  const done = await $.process
    .run(["sh", "-c", DRAW], { stdin: src })
    .catch(() => undefined);
  $.ui.toast(
    done?.exitCode === 0
      ? "Opening the tree in treefy…"
      : done?.exitCode === 126
        ? `This treefy can't draw a tree yet: update it with ${INSTALL}`
        : `treefy isn't installed: install it with ${INSTALL}`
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

// treefy in Claude's apps: each tree in a reply drawn as a view to fold and read, on the desktop and the phone, its state
// in `$.state`, one per block. The terminal and the editors keep the text, as Claude draws it. And the guard, everywhere.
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
    // The reply's room, its trees taking it in order
    const room = { ...ROOM };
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
          { src: p.text, k },
          s,
          (fn) => void update($, ref, fn),
          room,
          // The desktop alone: on the phone it would open a window on the computer
          e.surface === "desktop" ? () => openIn($, p.text) : undefined
        )
      );
    }
    const { Box } = els;
    // Space between the parts, so trees one after another stand apart
    return (
      <Box flexDirection="column" rowGap="md">
        {out}
      </Box>
    );
    // A view the engine refuses (a control character in a tree, say) draws the reply as it came, whole:
    // replaying `next` would keep only its last part.
  }).catch(() => ({ type: "engine", ref: 0 }));

  // The guard, on every surface: an edit of a tree doc or the store is refused, naming the verb that writes it; any other edit's
  // file gets its flow once, found while the edit waits (mod/guard.ts); the repos treefy is used in that changed since a stop last
  // checked them, and what a stop last said is left in each
  const found = new Map<string, ReturnType<typeof handOver>>();
  const told = new Set<string>();
  const changed = new Set<string>();
  const asked = new Map<string, string>();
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
      const no = await refusal(
        $,
        file,
        "content" in e && typeof e.content === "string" ? e.content : undefined
      ).catch(() => undefined);
      if (no) {
        return { deny: no };
      }
      if (!found.has(file)) {
        found.set(
          file,
          handOver($, file).catch(() => ({}))
        );
      }
      const ran = await next(e);
      // A refused edit changed nothing, and its result can carry nothing: the next try says it
      if (ran.deny !== undefined || ran.isError) {
        return ran;
      }
      const { root, note } = await found.get(file)!;
      if (root) {
        changed.add(root);
      }
      if (!note || told.has(file)) {
        return ran;
      }
      told.add(file);
      return { ...ran, context: [...(ran.context ?? []), note] };
    }
  );

  // A commit or a PR through the shell changes a repo too, though no file was edited here
  on("tool.call", { tool: "Bash" }, async ($, e, next) => {
    // Where it starts from, asked first: a cd in it moves the session
    const cwd = ENDS.test(e.command) ? await $.session.cwd() : undefined;
    const ran = await next(e);
    if (cwd !== undefined && ran.deny === undefined && !ran.isError) {
      const root = await endedIn($, e.command, cwd).catch(() => undefined);
      if (root) {
        changed.add(root);
      }
    }
    return ran;
  });

  // Before a stop after changes: what's left of them holds it once, and never twice with the same words; the stop that follows a hold
  // goes through, and so does one that only waits for the agents it started
  on("classic.Stop", async ($, e, next) => {
    if (
      e.stop_hook_active ||
      !changed.size ||
      e.background_tasks?.some((t) => /^(subagent|workflow)$/.test(t.type))
    ) {
      return next(e);
    }
    const roots = [...changed];
    changed.clear();
    const all = await Promise.all(
      roots.map(async (root) => {
        const ask = await leftAsk($, root);
        const said = asked.get(root) === ask;
        asked.set(root, ask ?? "");
        return said ? undefined : ask;
      })
    );
    const said = all.filter((x) => x !== undefined);
    const r = await next(e);
    // Another hook's reason stays, ours after it
    return said.length
      ? { ...r, block: [r.block, ...said].filter(Boolean).join("\n\n") }
      : r;
  });
  // A session starting, resumed or cleared, in a repo with treefy's store: the open notes the person left in the app, handed to the
  // agent once; a compaction is the same session, and says nothing again
  on("classic.SessionStart", async ($, e, next) => {
    const r = await next(e);
    if (e.source === "compact") {
      return r;
    }
    const note = await notesAtStart($, e.cwd).catch(() => undefined);
    return note
      ? { ...r, additionalContext: [...(r.additionalContext ?? []), note] }
      : r;
  });
  // A /clear goes on under a new session, with no session.start: what this one was told and changed ends with it
  on("session.end", ($, e, next) => {
    for (const set of [found, told, changed, asked]) {
      set.clear();
    }
    return next(e);
  });
};
