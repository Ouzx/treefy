import { useState } from "preact/hooks";

import { CopyIcon, Logo } from "../../shared/icons";

/**
 * The page when the app can't reach its server, as it says why: no key, as a tab kept from an earlier run has none for this one (each
 * run of treefy app makes a new key), or no server at all. Each with the command that starts one, to copy, and a way to try again.
 */
export function Unreached({ reason }: { reason: string }) {
  const [copied, setCopied] = useState(false);
  const keyless = /\bkey\b/i.test(reason);
  const copy = () =>
    void navigator.clipboard
      ?.writeText("treefy app")
      .then(() => setCopied(true))
      .catch(() => {});
  return (
    <main class="unreached">
      <div class="ur-card">
        <span class="ur-mark" aria-hidden="true">
          <Logo size={22} />
        </span>
        <h1>
          {keyless
            ? "This tab has no key for treefy's server"
            : "treefy's server isn't running here"}
        </h1>
        <p>
          {keyless
            ? "Each run of treefy app makes a new key, which the link it prints carries; a tab kept from an earlier run holds the old one. Open that link, or run it again: it opens its own window, already in."
            : "Nothing answers at this address. Run treefy app, and it opens its own window on your repos."}
        </p>
        <div class="ur-cmd">
          <code>treefy app</code>
          <button type="button" class="btn small" onClick={copy}>
            <CopyIcon size={13} /> {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <div class="ur-acts">
          <button type="button" class="btn" onClick={() => location.reload()}>
            Try again
          </button>
        </div>
        <p class="ur-why">{reason}</p>
      </div>
    </main>
  );
}
