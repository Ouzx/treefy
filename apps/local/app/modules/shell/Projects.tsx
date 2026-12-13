import { signal } from "@preact/signals";
import { useEffect, useRef, useState } from "preact/hooks";

import { Avatar } from "../../shared/bits";
import { Folder, Link, PathIcon, X } from "../../shared/icons";
import { Modal } from "../../shared/Modal";
import { go, name, names, open, src, startedWith, toast } from "../../store";

/** A dialog the connect buttons open: a GitHub link to connect, or the submodules of a repo just connected, to connect as well. */
export const asking = signal<
  | { kind: "github" }
  | {
      kind: "submodules";
      of: string;
      list: { path: string; folder: string }[];
    }
  | undefined
>();

/** Connects a folder's repo or a GitHub link's and opens it; its submodules checked out there are offered next. */
async function attach(to: string) {
  const s = src.value;
  const { name: n, submodules } = await s.connect!(to.trim());
  names.value = await s.projects();
  if (n !== name.value) {
    go({ view: "overview" });
    void open(n);
  }
  if (submodules.length) {
    asking.value = { kind: "submodules", of: n, list: submodules };
  }
}

/** The project switcher's list: each repo, and with the server, a folder's repo connected through the system's dialog, a GitHub link's, or one disconnected. */
export function Projects({
  close,
  start = false,
}: {
  close: () => void;
  start?: boolean;
}) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const pick = (n: string) => {
    close();
    if (n !== name.value) {
      go({ view: "overview" });
      void open(n);
    }
  };
  // Refused: the reason shows in place, under the list
  const run = (act: () => Promise<void>) => {
    setError(undefined);
    setBusy(true);
    act()
      .catch((e: unknown) =>
        setError(e instanceof Error ? e.message : String(e))
      )
      .finally(() => setBusy(false));
  };
  const s = src.value;
  return (
    <>
      {names.value.length > 0 && <div class="mg">Projects</div>}
      {names.value.map((n) => (
        <div key={n} style={{ display: "flex", alignItems: "center" }}>
          <button
            type="button"
            class={`mi ${n === name.value ? "on" : ""}`}
            onClick={() => pick(n)}
          >
            <Avatar name={n} />
            <span>{n}</span>
            {n === name.value && <span class="faint">current</span>}
          </button>
          {n !== startedWith.value && s.disconnect && (
            <button
              type="button"
              class="iconbtn sm"
              aria-label={`Disconnect ${n}`}
              title="Disconnect"
              onClick={() =>
                run(async () => {
                  await s.disconnect!(n);
                  names.value = names.value.filter((x) => x !== n);
                  if (n === name.value) {
                    pick(names.value[0]!);
                  }
                })
              }
            >
              <X size={14} />
            </button>
          )}
        </div>
      ))}
      {s.connect && (
        // A folder through the system's own dialog; a GitHub link in a dialog of its own
        <div class={`connect-row ${start ? "start" : ""}`}>
          {s.pick && (
            <button
              type="button"
              class={`btn ${start ? "" : "small"} primary`}
              disabled={busy}
              title="Pick a folder in your system's dialog"
              onClick={() =>
                run(async () => {
                  const to = await s.pick!();
                  if (to) {
                    await attach(to);
                    close();
                  }
                })
              }
            >
              <Folder size={14} />
              {busy ? "Connecting…" : "Browse…"}
            </button>
          )}
          <button
            type="button"
            class={`btn ${start ? "" : "small"} ghost`}
            disabled={busy}
            onClick={() => {
              close();
              asking.value = { kind: "github" };
            }}
          >
            <Link size={14} />
            GitHub link…
          </button>
        </div>
      )}
      {error && (
        <div
          role="alert"
          style={{
            padding: "8px 12px",
            color: "var(--red)",
            fontSize: "var(--text-md)",
            overflowWrap: "anywhere",
          }}
        >
          {error}
        </div>
      )}
    </>
  );
}

/** A GitHub repo connected by its link: gh clones it once into treefy's own folder, which a big one takes minutes for. */
export function GitHubLink() {
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; n: number }>();
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);
  const close = () => !busy && (asking.value = undefined);
  return (
    <Modal
      cls="pask"
      icon={<Link />}
      title="Connect a GitHub repo"
      onClose={close}
    >
      <form
        style={{ display: "contents" }}
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          setError(undefined);
          attach(link)
            .then(() => {
              if (asking.value?.kind === "github") {
                asking.value = undefined;
              }
            })
            .catch((x: unknown) =>
              setError((was) => ({
                text: x instanceof Error ? x.message : String(x),
                n: (was?.n ?? 0) + 1,
              }))
            )
            .finally(() => setBusy(false));
        }}
      >
        <div class="connect-gh">
          <p class="faint">
            Its link, as github.com/owner/name. treefy clones it once with gh,
            then keeps it for the next time.
          </p>
          <input
            ref={field}
            class="input"
            required
            disabled={busy}
            placeholder="https://github.com/owner/name"
            value={link}
            onInput={(e) => setLink(e.currentTarget.value)}
            aria-label="A GitHub repo's link"
          />
        </div>
        {error && (
          <p key={error.n} class="pask-no shake" role="alert">
            {error.text}
          </p>
        )}
        <div class="pask-foot">
          <button
            type="button"
            class="btn small ghost"
            disabled={busy}
            onClick={close}
          >
            Cancel
          </button>
          <button type="submit" class="btn small primary" disabled={busy}>
            {busy && <span class="pspin" aria-hidden="true" />}
            {busy ? "Cloning…" : "Connect"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** A repo just connected has submodules checked out: the ones ticked are connected as repos of their own, each with its branches and PRs. */
export function Submodules({
  of,
  list,
}: {
  of: string;
  list: { path: string; folder: string }[];
}) {
  const [ticked, setTicked] = useState(
    () => new Set(list.map((m) => m.folder))
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; n: number }>();
  const close = () => !busy && (asking.value = undefined);
  const go = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const s = src.value;
      for (const m of list.filter((x) => ticked.has(x.folder))) {
        await s.connect!(m.folder);
      }
      names.value = await s.projects();
      toast(
        `Connected ${ticked.size === 1 ? "one submodule" : `${ticked.size} submodules`}: switch to ${ticked.size === 1 ? "it" : "each"} from the project menu`
      );
      asking.value = undefined;
    } catch (x) {
      setError((was) => ({
        text: x instanceof Error ? x.message : String(x),
        n: (was?.n ?? 0) + 1,
      }));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      cls="pask"
      icon={<Folder />}
      title="Load its submodules as separate repos?"
      onClose={close}
    >
      <div class="connect-subs">
        <p class="faint">
          <b>{of}</b> has {list.length === 1 ? "a submodule" : "submodules"}.
          Each one you tick is connected as a repo of its own, with its own
          branches, reviews and PRs; its files stay in {of} too.
        </p>
        {list.map((m) => (
          <label key={m.folder} class="connect-sub">
            <input
              type="checkbox"
              checked={ticked.has(m.folder)}
              disabled={busy}
              onChange={(e) => {
                const next = new Set(ticked);
                if (e.currentTarget.checked) {
                  next.add(m.folder);
                } else {
                  next.delete(m.folder);
                }
                setTicked(next);
              }}
            />
            <PathIcon path={m.path} folder size={14} />
            <span class="mono">{m.path}</span>
          </label>
        ))}
      </div>
      {error && (
        <p key={error.n} class="pask-no shake" role="alert">
          {error.text}
        </p>
      )}
      <div class="pask-foot">
        <button
          type="button"
          class="btn small ghost"
          disabled={busy}
          onClick={close}
        >
          Not now
        </button>
        <button
          type="button"
          class="btn small primary"
          disabled={busy || ticked.size === 0}
          onClick={() => void go()}
        >
          {busy && <span class="pspin" aria-hidden="true" />}
          {ticked.size === 0
            ? "Connect"
            : `Connect ${ticked.size === 1 ? "it" : `these ${ticked.size}`}`}
        </button>
      </div>
    </Modal>
  );
}
