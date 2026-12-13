import { Branch } from "../../shared/icons";
import type { PrGraph } from "../../types";
import { Glyph } from "../graph/Graph";

/** What the atlas has nothing to draw for: what's missing, and how to get some. */
export function AtlasEmpty({
  kind,
  g,
  reload,
}: {
  kind: "docs" | "prs";
  g?: PrGraph;
  reload: () => void;
}) {
  return (
    <div class="atlas-empty">
      {kind === "docs" ? (
        <div class="atlas-empty-card">
          <div class="ei">
            <Glyph />
          </div>
          <h3>No tree docs here yet</h3>
          <p class="muted">
            A tree doc is a Markdown file whose tree tells one flow of the code,
            each node naming the code it explains;{" "}
            <span class="mono">docs/index.md</span> is the root tree the others
            hang from. Write one in{" "}
            <a
              class="linkish"
              href="https://github.com/Ouzx/treefy#readme"
              target="_blank"
              rel="noreferrer noopener"
            >
              the treefy format
            </a>
            , and it shows here.
          </p>
        </div>
      ) : (
        <div class="atlas-empty-card">
          <div class="ei">
            <Branch size={18} />
          </div>
          <h3>No PRs or branches yet</h3>
          <p class="muted">
            Each pull request shows here on the branch it merges into, and each
            branch here with commits of its own. Open a PR, or push a branch,
            then read again.
          </p>
          {g?.source === "local" && (
            <p class="faint">
              gh can't list this repo's PRs here: sign in with{" "}
              <span class="mono">gh auth login</span>, in a clone whose remote
              is on GitHub.
            </p>
          )}
          <button type="button" class="btn small" onClick={reload}>
            Read again
          </button>
        </div>
      )}
    </div>
  );
}
