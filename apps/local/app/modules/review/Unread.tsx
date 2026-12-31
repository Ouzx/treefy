import { unsaid } from "@treefy/core";
import type { Review } from "@treefy/core";
import { useMemo, useState } from "preact/hooks";

import { PathIcon, Sparkles, X } from "../../shared/icons";
import { useLayer } from "../../shared/Modal";
import { tip } from "../../shared/Tip";
import { plural } from "../../shared/util";
import { active, go, prereviews, route } from "../../store";

/**
 * In a change's header, quietly: the changed files its pre-review says nothing of, a press away (ADR-177). One with no ✗ reads as if all of
 * it had been read; nothing here means that it was, or that there is no pre-review.
 */
export function UnreadLine({ review }: { review: Review }) {
  const pre = prereviews.value.get(active.value ?? "");
  const left = useMemo(() => (pre ? unsaid(review, pre) : []), [review, pre]);
  const [open, setOpen] = useState(false);
  const says = `${plural(left.length, "file")} not pre-reviewed`;
  return left.length ? (
    <>
      <button
        type="button"
        class="btn small ghost cunread"
        aria-label={`Show the ${says}`}
        {...tip(
          "The pre-review makes no call on these: press for which they are"
        )}
        onClick={() => setOpen(true)}
      >
        <Sparkles size={14} />
        <span class="num">{left.length}</span>
        <span class="word"> not pre-reviewed</span>
      </button>
      {open && (
        <Files paths={left.map((f) => f.path)} onClose={() => setOpen(false)} />
      )}
    </>
  ) : null;
}

function Files({
  paths,
  onClose,
}: {
  paths: readonly string[];
  onClose: () => void;
}) {
  useLayer(true, onClose);
  return (
    <div class="sheet interdiff" role="dialog" aria-label="Not pre-reviewed">
      <div class="mh">
        <h2>Not pre-reviewed</h2>
        <span class="spacer" />
        <button
          type="button"
          class="iconbtn"
          onClick={onClose}
          aria-label="Close"
        >
          <X />
        </button>
      </div>
      <div class="sbody">
        <div class="faint">
          The pre-review makes no call on these, so nobody but you has read
          them. A press opens one in Diff.
        </div>
        {paths.map((path) => (
          <button
            type="button"
            class="unread-f mono"
            key={path}
            onClick={() => {
              onClose();
              const { entry, commits } = route.value;
              go({ commits, entry, file: path, hunk: 0, view: "diff" });
            }}
          >
            <PathIcon path={path} size={14} /> {path}
          </button>
        ))}
      </div>
    </div>
  );
}
