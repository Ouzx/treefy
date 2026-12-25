import type { Catalog, Facts } from "@treefy/core";
import type { ComponentChildren } from "preact";

import { Alert, Check, Info, Sparkles } from "../../shared/icons";
import { peek } from "../../shared/named";
import { plural } from "../../shared/util";
import { SETUP_ASK } from "../../store";
import { AskButton } from "../session/Ask";

/** One thing checked of the docs: how it stands, and what it's about. */
const Row = ({
  tone,
  title,
  children,
}: {
  tone: "ok" | "warn" | "bad";
  title: string;
  children: ComponentChildren;
}) => (
  <div class={`hrow ${tone}`}>
    {tone === "ok" ? (
      <Check size={16} />
    ) : tone === "warn" ? (
      <Info size={16} />
    ) : (
      <Alert size={16} />
    )}
    <div>
      <b>{title}</b>
      <div class="hsays">{children}</div>
    </div>
  </div>
);

/** Some docs by their paths, each opening in place, over the page. */
const Docs = ({ docs }: { docs: Catalog["flows"] }) => (
  <>
    {docs.map((f) => (
      <button
        key={f.path}
        type="button"
        class="hdoc"
        title={f.title}
        onClick={() => peek({ doc: f.path })}
      >
        {f.path}
        {f.variants.length > 1 && (
          <span class="num faint"> in {f.variants.length}</span>
        )}
      </button>
    ))}
  </>
);

/**
 * How the tree docs stand: whether a root tree holds them, reaches each, and whether two changes write one. What a doc names that isn't
 * there is their agent's, by `treefy health`. With no root tree, one can be asked for.
 */
export function Health({ cat, facts }: { cat: Catalog; facts?: Facts }) {
  const roots = cat.roots?.length ?? 0;
  const loose = cat.flows.filter((f) => f.loose);
  const twice = cat.flows.filter((f) => f.variants.length > 1);
  return (
    <section class="card health" aria-label="The docs' health">
      <h3>Health</h3>
      {roots ? (
        <Row tone="ok" title="Root tree">
          {facts ? (
            `${roots > 1 ? `The root trees of ${roots} repos reach` : `${cat.root} reaches`} ${facts.reached} of ${plural(cat.flows.length, "tree doc")}.`
          ) : (
            <span class="skel" />
          )}
        </Row>
      ) : (
        <Row tone="bad" title="No root tree">
          Add docs/index.md that attaches every flow, so reach can be checked;
          or have your agent set treefy up here.
          <AskButton
            ask={SETUP_ASK}
            cls="btn small init-now"
            icon={<Sparkles size={14} />}
          >
            Initialize treefy now
          </AskButton>
        </Row>
      )}
      {roots > 0 && (
        <Row
          tone={loose.length ? "bad" : "ok"}
          title={
            loose.length
              ? `${plural(loose.length, "doc")} the root can't reach`
              : "Every doc is reachable"
          }
        >
          {loose.length ? (
            <Docs docs={loose} />
          ) : (
            "Every tree doc hangs under the root tree."
          )}
        </Row>
      )}
      <Row
        tone={twice.length ? "warn" : "ok"}
        title={
          twice.length
            ? `${plural(twice.length, "flow")} changed in more than one place`
            : "No overlapping changes"
        }
      >
        {twice.length ? (
          <Docs docs={twice} />
        ) : (
          "No two branches or worktrees change the same tree doc."
        )}
      </Row>
    </section>
  );
}
