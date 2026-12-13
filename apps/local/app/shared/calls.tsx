import type { Call } from "../types";
import { Ask, Check, Tilde, X } from "./icons";

/** Your agent's doubt, where it was unsure as it worked: its mark's glyph, beside the calls' ✓ ? ✗. */
export const DOUBT = "~";

/** What your agent's mark says, in words, and its shade's class: a pre-review's call, or a doubt. */
export const CALL_WORDS: Record<
  Call | typeof DOUBT,
  [words: string, cls: string]
> = {
  "✗": ["wrong", "x"],
  "?": ["worth a look", "q"],
  "✓": ["fine to skim", "ok"],
  [DOUBT]: ["unsure here", "dq"],
};

const GLYPHS = { "✗": X, "?": Ask, "✓": Check, [DOUBT]: Tilde };
/** What a mark says, drawn: ✓ ? ✗ or a doubt's ~, in strokes the mark's CSS makes bold, so they read at its small size. */
export function CallGlyph({ call }: { call: Call | typeof DOUBT }) {
  const G = GLYPHS[call];
  return <G size={12} />;
}

/**
 * Your agent's mark: a pre-review's call, ✗, ? or ✓, or a doubt, ~; a dashed square with the agent's spark on it, all of it in your
 * agent's color, the call told by its glyph (CallGlyph) and a shade, never your round check, and its tooltip says whose it is. A mark
 * that opens what it says is a CallPop (shared/AgentCall.tsx).
 */
export function CallMark({
  call,
  title,
}: {
  call: Call | typeof DOUBT;
  title?: string;
}) {
  const say =
    title ??
    (call === DOUBT
      ? "Your agent's doubt"
      : `Your agent's call: ${CALL_WORDS[call][0]}`);
  return (
    <span
      class={`call ${CALL_WORDS[call][1]}`}
      role="img"
      title={say}
      aria-label={say}
    >
      <CallGlyph call={call} />
    </span>
  );
}
