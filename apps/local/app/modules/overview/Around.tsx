import { Avatar } from "../../shared/bits";
import { Branch, ChevronRight, Folder, Link } from "../../shared/icons";
import { go, home, name, names, open, src, toast } from "../../store";
import type { About } from "../../types";
import { goLink } from "../settings/LinkedRepos";

/** Opens a repo here: by its name when it's served, else connected by its folder first. */
async function openRepo({ path, project }: { path: string; project?: string }) {
  const s = src.value;
  try {
    const n = project ?? (await s.connect!(path)).name;
    names.value = await s.projects();
    if (n !== name.value) {
      // As the switcher does: the change open here is no change of that repo's
      go(home());
      await open(n);
    }
  } catch (e) {
    toast(`${path} didn't open: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/**
 * The repos around this one and who writes it, each a card under Health and the atlas, shown only with something to say (ADR-119):
 * the repos linked to it, each opened here by a press, as Settings links them; the repo it's a submodule of, opened when it's served
 * here, and its upstream remote; the five who made the most commits on its base in the 90 days to the newest.
 */
export function Around({ about }: { about: About }) {
  const { related, parent, contributors } = about;
  const up = parent?.of;
  return (
    <>
      {related.length > 0 && (
        <section class="card">
          <div class="ov-head">
            <h3>Related repos</h3>
            <button
              type="button"
              class="btn ghost small"
              onClick={() => goLink()}
              title="Link or unlink them in Settings › Linked repos"
            >
              <Link size={13} /> Settings
            </button>
          </div>
          <div class="ov-list">
            {related.map((r) => (
              <button
                key={r.name}
                type="button"
                class="ov-row"
                onClick={() => void openRepo(r)}
                title={`Open ${r.name} here: ${r.path}`}
              >
                <Avatar name={r.name} />
                <span class="ov-name">{r.name}</span>
                {r.branch && (
                  <span class="ov-sub mono">
                    <Branch size={12} />
                    <span class="ov-cut">{r.branch}</span>
                  </span>
                )}
                <ChevronRight size={14} class="ov-chev" />
              </button>
            ))}
          </div>
        </section>
      )}
      {parent && (
        <section class="card">
          <div class="ov-head">
            <h3>Parent</h3>
          </div>
          <div class="ov-list">
            {up &&
              (up.project ? (
                <button
                  type="button"
                  class="ov-row"
                  onClick={() => void openRepo(up)}
                  title={`Open ${up.project} here: ${up.path}`}
                >
                  <Folder size={14} />
                  <span class="ov-name">{up.project}</span>
                  <span class="ov-sub">superproject</span>
                  <ChevronRight size={14} class="ov-chev" />
                </button>
              ) : (
                <div class="ov-row" title={up.path}>
                  <Folder size={14} />
                  <span class="ov-name">
                    {up.path.slice(up.path.lastIndexOf("/") + 1)}
                  </span>
                  <span class="ov-sub">superproject</span>
                </div>
              ))}
            {parent.upstream && (
              <div class="ov-row" title={parent.upstream}>
                <Branch size={14} />
                <span class="ov-name">upstream</span>
                <span class="ov-sub mono">
                  <span class="ov-cut">{parent.upstream}</span>
                </span>
              </div>
            )}
          </div>
        </section>
      )}
      {contributors.length > 0 && (
        <section class="card">
          <div class="ov-head">
            <h3>Contributors</h3>
            <span class="ov-about">on {about.base}, its last 90 days</span>
          </div>
          <div class="ov-list">
            {contributors.map((c, i) => (
              <div key={c.name} class="ov-row">
                <Avatar name={c.name} />
                <span class="ov-name">{c.name}</span>
                <span class="ov-sub">{c.commits.toLocaleString()}</span>
                <i
                  class="ov-share"
                  style={{
                    "--of": c.commits / contributors[0]!.commits,
                    "--i": i,
                  }}
                />
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
