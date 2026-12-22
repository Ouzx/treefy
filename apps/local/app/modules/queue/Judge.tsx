import type { Verdict } from "@treefy/core";
import type { ComponentChildren } from "preact";

import { Check, Message } from "../../shared/icons";
import { tip } from "../../shared/Tip";

/** What to say of a task: approve it or send it back, pressed again to take it back; `lead`, approving is what's next. */
export function Judge({
  stands,
  lead,
  onJudge,
  children,
}: {
  stands?: Verdict["kind"];
  lead?: boolean;
  onJudge: (kind: Verdict["kind"]) => void;
  children?: ComponentChildren;
}) {
  return (
    <div class="qu-acts">
      <button
        type="button"
        class={`btn vbtn ok ${stands === "approved" ? "on" : lead && !stands ? "primary" : ""}`}
        aria-pressed={stands === "approved"}
        {...tip(
          stands === "approved"
            ? "Approved: press to take it back"
            : "Approve it, in every repo it's in",
          "approve"
        )}
        onClick={() => onJudge("approved")}
      >
        <Check size={14} /> {stands === "approved" ? "Approved" : "Approve"}
      </button>
      <button
        type="button"
        class={`btn vbtn ask ${stands === "changes" ? "on" : ""}`}
        aria-pressed={stands === "changes"}
        {...tip(
          stands === "changes"
            ? "Sent back: press to take it back"
            : "Send it back: write each must-fix in the session",
          "changes"
        )}
        onClick={() => onJudge("changes")}
      >
        <Message size={14} /> {stands === "changes" ? "Sent back" : "Send back"}
      </button>
      {children}
    </div>
  );
}
