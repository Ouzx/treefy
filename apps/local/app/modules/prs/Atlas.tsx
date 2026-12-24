import { leads } from "@treefy/core";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";

import { Badge, EntryIcon } from "../../shared/bits";
import { hubbed, plan, SHAPES } from "../../shared/graph";
import type { Shape } from "../../shared/graph";
import {
  Fit,
  Minus,
  Plus,
  PullRequest,
  Search,
  UpDown,
  X,
} from "../../shared/icons";
import { reviewOf } from "../../shared/inbox";
import { controlOf, which as keyOf, stepTo, inField } from "../../shared/keys";
import { Menu } from "../../shared/Menu";
import { codeOf } from "../../shared/named";
import { outline } from "../../shared/outline";
import {
  allPrs,
  filesOf,
  graphs,
  isWorkspace,
  openIn,
  repoName,
} from "../../shared/prs";
import { reveal } from "../../shared/scroll";
import { SideLine } from "../../shared/SideLine";
import { tip as keyTip, pressKey } from "../../shared/Tip";
import { model } from "../../shared/tree";
import { fuzzy, store as kept, plural, zoomOf } from "../../shared/util";
import {
  fill,
  go,
  here,
  loadReview,
  name,
  patch,
  project,
  reviews,
  route,
  src,
  toast,
} from "../../store";
import type { Route } from "../../store";
import type { Pr, PrLink } from "../../types";
import { DocPanel } from "../docs/Docs";
import { ArrowDef, calm, GraphDraw, measure, remeasure } from "../graph/Graph";
import { docsGraph, prsGraph } from "../graph/graphs";
import { AtlasEmpty } from "./AtlasEmpty";
import { DocTip } from "./DocTip";
import { GraphLegend } from "./GraphLegend";
import {
  isNews,
  openFirst,
  PrSide,
  readPrs,
  shownStates,
  STATES,
  sync,
} from "./Prs";
import { ShapePicker } from "./ShapePicker";
import { layout, lighting } from "./stars";

/**
 * An atlas page: the tree docs' (a doc picked is read in its side), or the PRs'; drawn in the shape picked for it, panned and zoomed,
 * the view gliding to a node picked and toward the pointer on the wheel.
 */
export function Atlas({ kind }: { kind: "docs" | "prs" }) {
  const p = project.value!;
  const cat = p.catalog;
  const r = route.value;
  const entry = r.entry;
  const review = entry ? reviews.value.get(entry) : undefined;
  useEffect(() => {
    if (entry) {
      loadReview(entry).catch(() => {});
    }
  }, [entry]);
  const stage = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState<string | undefined>();
  const [q, setQ] = useState("");
  const lit = useMemo(() => lighting(review), [review]);
  const geo = useMemo(() => layout(cat, lit), [cat, lit]);
  const rows = useMemo(() => outline(cat), [cat]);

  // Which atlas, the docs' or the PRs', and the shape each is drawn in, kept in this browser
  const which = kind;
  const [shapes, setShapes] = useState(() => ({
    docs: kept.get<Shape>("treefy:shape:docs", "radial"),
    prs: kept.get<Shape>("treefy:shape:prs", "metro"),
  }));
  const shape = shapes[which];
  const pickShape = (to: Shape) => (
    setShapes((x) => ({ ...x, [which]: to })),
    kept.set(`treefy:shape:${which}`, to)
  );
  // The PRs, read once the PR atlas opens, and again when asked. The map is one repo's (ADR-142): the picked PR's, else the one its
  // name in the side was pressed for, else the first the side lists
  const all = graphs.value;
  const own = allPrs.value.find((x) => x.id === r.pr);
  const [repo, setRepo] = useState<string>();
  const onMap = own ? (own.repo ?? "") : repo;
  useEffect(() => setRepo(onMap), [onMap]);
  const prs = all.find((g) => (g.repo ?? "") === onMap) ?? openFirst(all)[0];
  const mapped = prs?.repo ?? "";
  /** Puts a repo on the map; the PR picked of another lets go. */
  const showRepo = (to: string) => (
    setRepo(to),
    onMap !== to && r.pr && patch({ pr: undefined })
  );
  const [links, setLinks] = useState<PrLink[]>([]);
  const [states, setStates] = useState(shownStates);
  const [connecting, setConnecting] = useState<string>();
  const loadPrs = (again = false) =>
    void Promise.all([readPrs(again), src.value.links(name.value)]).then(
      ([, l]) => setLinks(l),
      (e: unknown) =>
        toast(
          `The PRs weren't read: ${e instanceof Error ? e.message : String(e)}`
        )
    );
  useEffect(() => {
    if (which === "prs") {
      loadPrs();
    }
  }, [which]);
  // Each file's flows, from the code their nodes name: where a PR's files sit
  const flowsByFile = useMemo(() => {
    const out = new Map<string, { path: string; title: string }[]>();
    for (const f of cat.flows) {
      for (const [, n] of model(f.tree).byId) {
        for (const pl of codeOf(f.path, n)) {
          const list = out.get(pl.path) ?? [];
          if (!list.some((x) => x.path === f.path)) {
            out.set(pl.path, [...list, { path: f.path, title: f.title }]);
          }
        }
      }
    }
    return out;
  }, [cat]);
  const flowsOf = (pr: Pr) => [
    ...new Map(
      filesOf(pr)
        .flatMap((f) => flowsByFile.get(f) ?? [])
        .map((x) => [x.path, x])
    ).values(),
  ];
  const lead = useMemo(
    () => new Set([...leads(geo.attach, lit.changed), ...lit.changed]),
    [geo, lit]
  );
  const graph = useMemo(() => {
    if (which === "prs") {
      return prsGraph(
        {
          base: prs?.base ?? "",
          source: prs?.source ?? "local",
          prs: (prs?.prs ?? []).filter((x) => states.has(x.state)),
        },
        links,
        (f) => flowsByFile.get(mapped ? `${mapped}/${f}` : f)?.[0]?.title
      );
    }
    const g = docsGraph(
      rows,
      lit.changed,
      lead,
      geo.edges.filter((e) => e.cross)
    );
    // Each doc a star as big as its tree, a dot for each of its nodes
    for (const n of g.nodes) {
      const s = geo.stars.get(n.id);
      if (s) {
        Object.assign(n, { r: s.r, dots: s.dots.map((d) => d.tone) });
      }
    }
    return g;
  }, [which, prs, mapped, links, states, flowsByFile, rows, lit, lead, geo]);
  // In radial, force and islands, each branch the PRs merge into is a hub they gather around
  const shown = useMemo(
    () => hubbed(shape, graph.nodes, graph.edges),
    [shape, graph]
  );
  // Where you dropped nodes, each atlas and shape its own, kept in this browser by project: the next plan keeps them, Unpin lets them go
  const pinKey = `treefy:pins:${which}:${name.value}${mapped ? `:${mapped}` : ""}`;
  const pinsBy = useMemo(
    () =>
      new Map(
        Object.entries(
          kept.get<Record<string, Record<string, { x: number; y: number }>>>(
            pinKey,
            {}
          )
        ).map(([s, all]) => [s, new Map(Object.entries(all))])
      ),
    [pinKey]
  );
  const keepPins = () =>
    kept.set(
      pinKey,
      Object.fromEntries(
        [...pinsBy].map(([s, all]) => [s, Object.fromEntries(all)])
      )
    );
  const pinsOf = (s: Shape) =>
    pinsBy.get(s) ?? pinsBy.set(s, new Map()).get(s)!;
  const [, setPinned] = useState(0);
  const [unpinned, setUnpinned] = useState(0);
  // Labels are measured in the atlas's fonts: again once they've loaded
  const [fonts, setFonts] = useState(0);
  useEffect(
    () => void document.fonts?.ready.then(() => (remeasure(), setFonts(1))),
    []
  );
  const gp = useMemo(
    () => plan(shape, shown.nodes, shown.edges, measure, pinsOf(shape)),
    [shape, shown, fonts, unpinned, pinsBy]
  );
  const box = gp.box;
  const sky = which === "docs" && (shape === "radial" || shape === "force");
  // A node picked keeps its stack or its tree, what it names and what names it, its hub and its links bright; a hub its PRs
  const near = useMemo(() => {
    const at = which === "prs" ? (r.pr ?? focus) : focus;
    if (!at) {
      return undefined;
    }
    const keep = new Set([at]);
    for (const e of shown.edges) {
      if (e.from === at || e.to === at) {
        keep.add(e.from).add(e.to);
      }
    }
    return keep;
  }, [which, r.pr, focus, shown]);
  const picked = which === "prs" ? r.pr : r.doc;
  // A pick glides the view to it only when you just made it, in the atlas or its side: not on load, back or forward, or from elsewhere
  const asked = useRef({ how: "", t: 0 });
  const ask = (how: "atlas" | "side") =>
    (asked.current = { how, t: performance.now() });
  const pickNode = (id: string) => {
    ask("atlas");
    if (which === "docs") {
      return (setFocus(id), patch({ doc: id, node: undefined }));
    }
    // A hub lights its PRs, the view's own pick: the PR picked lets go for it
    if (id.startsWith("hub:")) {
      return void (setFocus(id), r.pr && patch({ pr: undefined }));
    }
    return pickPr(id);
  };
  /** Picks a PR; while a link is drawn, that's its other end, one of another repo too. */
  const pickPr = (id: string) => {
    if (connecting && connecting !== id) {
      return void src.value
        .saveLink(name.value, { from: connecting, to: id })
        .then(() => (setConnecting(undefined), loadPrs()))
        .catch((e: unknown) =>
          toast(e instanceof Error ? e.message : String(e))
        );
    }
    return patch({ pr: id });
  };
  /** Lets the pick go; a step back brings it again. */
  const drop = () => {
    setFocus(undefined);
    if (which === "prs" ? r.pr : r.doc) {
      patch(
        which === "prs"
          ? { pr: undefined }
          : { doc: undefined, node: undefined }
      );
    }
  };
  const openNode = (id: string) => {
    if (which === "docs") {
      return openDoc(id);
    }
    const x = prs?.prs.find((y) => y.id === id);
    const at = x && reviewOf(x);
    if (at) {
      go({ view: "review", entry: at });
    } else if (x?.url) {
      window.open(x.url, "_blank", "noopener");
    }
  };

  // The view: drawn straight to the page each frame, gliding toward where it's aimed
  const vp = useRef<SVGGElement>(null);
  const cam = useRef({ k: 1, x: 0, y: 0 });
  const aim = useRef<{ k: number; x: number; y: number } | undefined>(
    undefined
  );
  const size = useRef({ w: 0, h: 0 });
  const glider = useRef(0);
  const far = useRef("");
  const draw = () => {
    const c = cam.current;
    vp.current?.setAttribute(
      "transform",
      `translate(${c.x} ${c.y}) scale(${c.k})`
    );
    // Far out, second lines fade, then names, but for the ones lit
    const f = c.k < 0.3 ? "names" : c.k < 0.5 ? "subs" : "";
    if (f !== far.current) {
      stage.current?.setAttribute("data-far", (far.current = f));
    }
  };
  const glide = (to: { k: number; x: number; y: number }, smooth = true) => {
    if (!smooth || calm()) {
      [cam.current, aim.current] = [to, undefined];
      return draw();
    }
    aim.current = to;
    if (glider.current) {
      return;
    }
    let last = performance.now();
    const tick = (t: number) => {
      const [a, c] = [aim.current, cam.current];
      if (!a) {
        return void (glider.current = 0);
      }
      const f = 1 - Math.exp(-(t - last) / 80);
      last = t;
      cam.current = {
        k: c.k + (a.k - c.k) * f,
        x: c.x + (a.x - c.x) * f,
        y: c.y + (a.y - c.y) * f,
      };
      if (
        Math.abs(a.k - c.k) < a.k * 1e-3 &&
        Math.abs(a.x - c.x) < 0.5 &&
        Math.abs(a.y - c.y) < 0.5
      ) {
        [cam.current, aim.current] = [a, undefined];
      }
      draw();
      glider.current = aim.current ? requestAnimationFrame(tick) : 0;
    };
    glider.current = requestAnimationFrame(tick);
  };
  useEffect(() => () => cancelAnimationFrame(glider.current), []);
  /** The whole graph in view; whether there was a stage to fit it to. */
  const fit = (smooth = true) => {
    const { w, h } = size.current;
    if (!w || !h) {
      return false;
    }
    const k = Math.min(w / (box.x1 - box.x0), h / (box.y1 - box.y0), 1.6);
    glide(
      {
        k,
        x: w / 2 - ((box.x0 + box.x1) / 2) * k,
        y: h / 2 - ((box.y0 + box.y1) / 2) * k,
      },
      smooth
    );
    return true;
  };
  // Fitted once there is a graph and a stage: at once the first time, gliding when the data or the shape moves it
  const fitted = useRef(false);
  const empty = !graph.nodes.length;
  const refit = useRef(() => {});
  refit.current = () => {
    if (!empty) {
      fitted.current = fit(fitted.current) || fitted.current;
    }
  };
  useLayoutEffect(() => {
    const el = stage.current!;
    size.current = { w: el.clientWidth, h: el.clientHeight };
    // A stage that changes size keeps what's in its middle there; one that had no size yet fits
    const ro = new ResizeObserver(() => {
      const [w, h, s] = [el.clientWidth, el.clientHeight, size.current];
      for (const v of [cam.current, aim.current]) {
        if (v) {
          [v.x, v.y] = [v.x + (w - s.w) / 2, v.y + (h - s.h) / 2];
        }
      }
      size.current = { w, h };
      if (fitted.current) {
        draw();
      } else {
        refit.current();
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => refit.current(), [box.x0, box.y0, box.x1, box.y1, empty]);
  // Each atlas its own places, written by the drawing as its nodes move
  const live = useMemo(
    () => new Map<string, { x: number; y: number }>(),
    [which, mapped]
  );
  const center = (id: string, closer = false) => {
    const [at, { w, h }, v] = [
      live.get(id),
      size.current,
      aim.current ?? cam.current,
    ];
    if (!at || !w) {
      return;
    }
    const k = closer ? Math.max(v.k, 1) : v.k;
    glide({ k, x: w / 2 - at.x * k, y: h / 2 - at.y * k });
  };
  // A pick you made glides to it: from the atlas as it is, from the side closer; any other leaves the view alone
  useEffect(() => {
    const { how, t } = asked.current;
    asked.current = { how: "", t: 0 };
    if (picked && how && performance.now() - t < 1000) {
      center(picked, how === "side");
    }
  }, [picked]);
  // A doc open is what the arrows scroll
  const reading = which === "docs" && !!r.doc;
  useEffect(() => {
    if (!reading) {
      return;
    }
    here.read = () => document.querySelector(".docpanel");
    return () => void (here.read = undefined);
  }, [reading]);
  // Esc lets the pick go, or the link being drawn, once no layer over the page took it first (shared/Modal.tsx#useLayer). W and S walk the
  // side's list, the map gliding to each; D or Enter goes in, the doc read or the PR reviewed, and A comes out, the doc closed or the
  // PR let go. The camera's keys: the arrows move around, as they scroll elsewhere, Q and E change the shape, = and - zoom, Space fits
  // it all, as a game's camera re-centers. A doc open has the arrows, and W and S walk its nodes (modules/docs/Docs.tsx#DocPanel)
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (inField(e) || document.querySelector(".scrim, :popover-open")) {
        return;
      }
      const k = keyOf(e, [
        "close",
        "out",
        "in",
        ...(reading
          ? []
          : ([
              "up",
              "down",
              "scrollUp",
              "scrollDown",
              "scrollLeft",
              "scrollRight",
            ] as const)),
        "prevTab",
        "nextTab",
        "zoomIn",
        "zoomOut",
        "act",
        ...(which === "prs" ? PR_KEYS : (["open"] as const)),
      ]);
      if (!k) {
        return;
      }
      // Enter on a control is the control's
      const control = !!(e.target as HTMLElement).closest?.("button, a");
      // A PR's actions: the picked card's button, else the side's own (Read again, Clean up); D reviews it, as Enter does
      if (
        which === "prs" &&
        (k === "in" || (PR_KEYS as readonly string[]).includes(k))
      ) {
        const a = k === "in" ? "open" : (k as (typeof PR_KEYS)[number]);
        if (
          (k !== "open" || !control) &&
          (pressKey(a, document.querySelector(".pcard")) ||
            pressKey(a, document.querySelector(".prside")))
        ) {
          e.preventDefault();
        }
        return;
      }
      if (k === "in" || k === "open") {
        if (!reading && focus && (k === "in" || !control)) {
          e.preventDefault();
          center(focus, true);
          patch({ doc: focus, node: undefined });
        }
        return;
      }
      if (k === "close" || k === "out") {
        if (connecting) {
          setConnecting(undefined);
        } else if (k === "out" && reading) {
          patch({ doc: undefined, node: undefined });
        } else if (picked || focus) {
          drop();
        }
        return;
      }
      if (k === "act" && controlOf(e.target, document.documentElement)) {
        return;
      }
      e.preventDefault();
      const v = aim.current ?? cam.current;
      const step = 120;
      if (k === "up" || k === "down") {
        const items = [
          ...document.querySelectorAll<HTMLElement>(
            ".atlas-side :is(.flowitem, .pitem)"
          ),
        ];
        const i = items.findIndex((x) => x.matches(".focus, .on"));
        const to = items[stepTo(items.length, i, k === "down") ?? -1];
        const at = to && (JSON.parse(to.dataset.at!) as Partial<Route>);
        if (at?.pr) {
          ask("atlas");
          fill({ pr: at.pr });
        } else if (at?.doc) {
          setFocus(at.doc);
          center(at.doc);
        }
        requestAnimationFrame(() =>
          reveal(
            document.querySelector(
              ".atlas-side :is(.flowitem.focus, .pitem.on)"
            ),
            false
          )
        );
      } else if (k === "prevTab" || k === "nextTab") {
        const i = SHAPES.findIndex((x) => x.value === shape);
        pickShape(
          SHAPES[
            (i + (k === "nextTab" ? 1 : SHAPES.length - 1)) % SHAPES.length
          ]!.value
        );
      } else if (k === "zoomIn" || k === "zoomOut") {
        zoom(k === "zoomIn" ? 1.25 : 0.8);
      } else if (k === "act") {
        fit();
      } else {
        glide({
          k: v.k,
          x:
            v.x + (k === "scrollLeft" ? step : k === "scrollRight" ? -step : 0),
          y: v.y + (k === "scrollUp" ? step : k === "scrollDown" ? -step : 0),
        });
      }
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  });
  const zoom = (
    f: number,
    cx = size.current.w / 2,
    cy = size.current.h / 2
  ) => {
    const v = aim.current ?? cam.current;
    const k = Math.min(4, Math.max(0.05, v.k * f));
    glide({
      k,
      x: cx - ((cx - v.x) / v.k) * k,
      y: cy - ((cy - v.y) / v.k) * k,
    });
  };
  // A pointer's screen pixels, as the stage's own: the app's zoom divided out
  const toWorld = (x: number, y: number) => {
    const [b, c, z] = [
      stage.current!.getBoundingClientRect(),
      cam.current,
      zoomOf(),
    ];
    return {
      x: ((x - b.left) / z - c.x) / c.k,
      y: ((y - b.top) / z - c.y) / c.k,
    };
  };
  const pan = useRef<{
    x: number;
    y: number;
    vx: number;
    vy: number;
    moved: boolean;
    z: number;
  } | null>(null);
  const pins = pinsOf(shape);
  const unpin = () => (pins.clear(), keepPins(), setUnpinned((n) => n + 1));
  const tip = useRef<((path?: string, e?: PointerEvent) => void) | undefined>(
    undefined
  );
  const openDoc = (path: string) => {
    if (review && lit.docs.has(path)) {
      go({ view: "review", entry, doc: path });
    } else {
      patch({ doc: path, node: undefined });
    }
  };
  const shownRows = q.trim()
    ? rows.filter((x) => fuzzy(q, `${x.title} ${x.path}`))
    : rows;
  const changed = [...lit.changed];
  // Nothing to draw: no tree docs, or no PRs and no branches of their own; or every PR in a state the side hides
  const none =
    which === "docs"
      ? !cat.flows.length
      : all.length > 0 && !allPrs.value.length;
  const hidden = which === "prs" && !!prs?.prs.length && empty;
  // A PR that changed since you looked: its name bold, until you pick it
  const prById = useMemo(
    () => new Map((prs?.prs ?? []).map((x) => [x.id, x])),
    [prs]
  );
  const news =
    prs && which === "prs"
      ? (id: string) =>
          id !== r.pr && !!prById.get(id) && isNews(prById.get(id)!)
      : undefined;
  // A press or a key in the side is yours: the pick it makes glides there
  const side = {
    onPointerDownCapture: (e: PointerEvent) => e.button === 0 && ask("side"),
    onKeyDownCapture: (e: KeyboardEvent) =>
      (e.key === "Enter" || e.key === " ") && ask("side"),
  };

  return (
    <div
      class={`atlas-wrap ${which === "docs" && r.doc ? "reading" : ""} ${(which === "docs" && r.doc) || (which === "prs" && r.pr) ? "side-open" : ""}`}
    >
      <div
        ref={stage}
        class="atlas-stage"
        onWheel={(e) => {
          e.preventDefault();
          const [b, z] = [stage.current!.getBoundingClientRect(), zoomOf()];
          zoom(
            Math.exp(-e.deltaY * 0.0016),
            (e.clientX - b.left) / z,
            (e.clientY - b.top) / z
          );
        }}
        onPointerDown={(e) => {
          // A press on a node or a control is theirs: only the background pans
          if (
            (e.target as Element).closest(
              ".a-doc, .atlas-float, .atlas-tools, button, input, select"
            )
          ) {
            return;
          }
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          pan.current = {
            x: e.clientX,
            y: e.clientY,
            vx: cam.current.x,
            vy: cam.current.y,
            moved: false,
            z: zoomOf(),
          };
        }}
        onPointerMove={(e) => {
          const d = pan.current;
          if (!d) {
            return;
          }
          if (
            !d.moved &&
            Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 3
          ) {
            ((d.moved = true), e.currentTarget.classList.add("dragging"));
          }
          aim.current = undefined;
          cam.current = {
            ...cam.current,
            x: d.vx + (e.clientX - d.x) / d.z,
            y: d.vy + (e.clientY - d.y) / d.z,
          };
          draw();
        }}
        onPointerUp={(e) => {
          // A press on the background lets the pick go, or the link being drawn
          if (pan.current && !pan.current.moved) {
            connecting ? setConnecting(undefined) : drop();
          }
          pan.current = null;
          e.currentTarget.classList.remove("dragging");
        }}
        // A pointer the browser takes back (a touch turned into a scroll, a lost window) ends the pan where it is, picking nothing
        onPointerCancel={(e) => {
          pan.current = null;
          e.currentTarget.classList.remove("dragging");
        }}
      >
        <svg
          role="img"
          aria-label={
            which === "prs"
              ? "The PRs of this project"
              : "The tree docs of this project"
          }
        >
          <ArrowDef />
          <g
            ref={vp}
            transform={`translate(${cam.current.x} ${cam.current.y}) scale(${cam.current.k})`}
          >
            <GraphDraw
              key={`${which}:${mapped}`}
              shape={shape}
              plan={gp}
              nodes={shown.nodes}
              edges={shown.edges}
              docs={which === "docs"}
              sel={which === "prs" ? (r.pr ?? focus) : (r.doc ?? focus)}
              near={near}
              live={live}
              toWorld={toWorld}
              pins={pins}
              news={news}
              onPins={() => (keepPins(), setPinned((n) => n + 1))}
              onPick={pickNode}
              onOpen={openNode}
              onHover={
                which === "docs" ? (id, e) => tip.current?.(id, e) : undefined
              }
            />
          </g>
        </svg>

        {which === "docs" && (
          <DocTip api={tip} stage={stage} cat={cat} lit={lit} review={review} />
        )}
        {none && (
          <AtlasEmpty
            kind={which}
            g={prs}
            reload={() => void sync(name.value, "asked").then(() => loadPrs())}
          />
        )}
        {hidden && (
          <div class="atlas-empty">
            <div class="atlas-empty-card">
              <h3>None in the states shown</h3>
              <p class="muted">
                Every PR {isWorkspace() ? `of ${repoName(mapped)}` : "here"} is
                in a state the side hides. Turn one on there, or show them all.
              </p>
              <button
                type="button"
                class="btn small"
                onClick={() => (
                  kept.set("treefy:pr-states", STATES),
                  setStates(new Set(STATES))
                )}
              >
                Show every state
              </button>
            </div>
          </div>
        )}
        {which === "prs" && !none && isWorkspace() && (
          <div class="atlas-repo">
            <Menu
              name="repo"
              label="Switch the repo on the map"
              trigger={() => (
                <button type="button" class="btn small">
                  <span key={mapped} class="nm">
                    {repoName(mapped)}
                  </span>
                  <UpDown size={13} class="chev" />
                </button>
              )}
            >
              {(close) =>
                openFirst(all).map((g) => (
                  <button
                    key={g.repo ?? ""}
                    type="button"
                    class={`mi ${(g.repo ?? "") === mapped ? "on" : ""}`}
                    onClick={() => (close(), showRepo(g.repo ?? ""))}
                  >
                    <PullRequest size={14} />
                    <span>{repoName(g.repo)}</span>
                    <span class="faint num">
                      {g.prs.filter((x) => states.has(x.state)).length}
                    </span>
                  </button>
                ))
              }
            </Menu>
          </div>
        )}
        <div class={`atlas-tools ${empty ? "away" : ""}`}>
          <button
            type="button"
            class="btn small"
            onClick={() => zoom(1.25)}
            aria-label="Zoom in"
            {...keyTip("Zoom in", "zoomIn")}
          >
            <Plus size={14} />
          </button>
          <button
            type="button"
            class="btn small"
            onClick={() => zoom(0.8)}
            aria-label="Zoom out"
            {...keyTip("Zoom out", "zoomOut")}
          >
            <Minus size={14} />
          </button>
          <button
            type="button"
            class="btn small"
            onClick={() => fit()}
            {...keyTip("Fit the whole map in view", "act")}
          >
            <Fit size={14} /> Fit
          </button>
          {pins.size > 0 && (
            <button
              type="button"
              class="btn small atlas-unpin"
              onClick={unpin}
              title="Let every node you dropped in this shape go back to its place"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M9 4h6M10 4v5.5L7 13h10l-3-3.5V4M12 13v7" />
              </svg>
              Unpin{" "}
              <span key={pins.size} class="num atlas-count">
                {pins.size}
              </span>
            </button>
          )}
        </div>
        <div class={`atlas-float ${empty ? "away" : ""}`}>
          <ShapePicker value={shape} onChange={pickShape} />
          {sky ? (
            <div class="legend" key="sky" aria-label="Legend">
              <span>
                <svg width="22" height="10" aria-hidden="true">
                  <path d="M1 5h20" class="a-edge lit" />
                </svg>
                path to a change
              </span>
              <span>
                <svg width="22" height="10" aria-hidden="true">
                  <path d="M1 5h20" class="a-edge cross" />
                </svg>
                cross-link
              </span>
              <span>
                <span class="dot green" /> added <span class="dot red" />{" "}
                removed <span class="dot amber" /> flagged
              </span>
              <span>
                <svg width="14" height="14" aria-hidden="true">
                  <circle
                    cx="7"
                    cy="7"
                    r="5.5"
                    fill="none"
                    stroke="var(--red)"
                    stroke-dasharray="3 3"
                  />
                </svg>
                the root can't reach it
              </span>
            </div>
          ) : (
            <GraphLegend
              key={which}
              prs={which === "prs"}
              hubs={
                shape === "radial" || shape === "force" || shape === "islands"
              }
            />
          )}
        </div>
      </div>
      {/* Its line, where W and S walk the side: Shift and the side arrows move it too */}
      <SideLine name={which === "prs" ? "prs" : r.doc ? "doc" : "docs"} keys />
      {which === "docs" && r.doc ? (
        <aside class="atlas-side" {...side}>
          <DocPanel
            path={r.doc}
            node={r.node}
            onBack={() => patch({ doc: undefined, node: undefined })}
          />
          <button
            type="button"
            class="iconbtn sm atlas-close"
            {...keyTip("Close the doc", "close")}
            aria-label="Close the doc"
            onClick={() => patch({ doc: undefined, node: undefined })}
          >
            <X size={14} />
          </button>
        </aside>
      ) : which === "prs" ? (
        <aside class="atlas-side" {...side}>
          <PrSide
            map={mapped}
            setMap={showRepo}
            links={links}
            sel={r.pr}
            states={states}
            setStates={setStates}
            flowsOf={flowsOf}
            connecting={connecting}
            setConnecting={setConnecting}
            pick={pickPr}
            reload={loadPrs}
          />
        </aside>
      ) : (
        <aside class="atlas-side" {...side}>
          <div class="head">
            <div>
              <div style={{ fontWeight: 600, letterSpacing: "-0.02em" }}>
                Atlas
              </div>
              <div class="muted" style={{ fontSize: "var(--text-md)" }}>
                {plural(cat.flows.length, "tree doc")} around{" "}
                {cat.root ? (
                  <span class="mono">{cat.root}</span>
                ) : (
                  "no root tree"
                )}
              </div>
            </div>
            <label
              class="muted"
              style={{
                fontSize: "var(--text-sm)",
                display: "grid",
                gap: "8px",
              }}
            >
              Light up a change
              <select
                class="input"
                value={entry ?? ""}
                onChange={(e) =>
                  patch({ entry: e.currentTarget.value || undefined })
                }
              >
                <option value="">No change</option>
                {p.entries.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.label}
                    {e.subject ? ` · ${e.subject.slice(0, 48)}` : ""}
                  </option>
                ))}
              </select>
            </label>
            {review && (
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <Badge tone="amber">
                  {plural(changed.length, "flow")} changed
                </Badge>
                {openIn(entry!, review).length ? (
                  <Badge tone="red">
                    {plural(openIn(entry!, review).length, "open flag")}
                  </Badge>
                ) : (
                  <Badge tone="green">no open flag</Badge>
                )}
                <button
                  type="button"
                  class="btn small"
                  onClick={() => go({ view: "review", entry })}
                >
                  <EntryIcon entry={p.entries.find((x) => x.id === entry)} />{" "}
                  Review it
                </button>
              </div>
            )}
            <div style={{ position: "relative" }}>
              <span
                style={{
                  position: "absolute",
                  left: "10px",
                  top: "9px",
                  color: "var(--fg-3)",
                }}
              >
                <Search size={15} />
              </span>
              <input
                class="input"
                style={{ paddingLeft: "32px" }}
                placeholder="Find a flow"
                value={q}
                onInput={(e) => setQ(e.currentTarget.value)}
                aria-label="Find a flow"
              />
            </div>
          </div>
          <div class="scroll" style={{ flex: 1, minHeight: 0 }}>
            <div class="flowlist">
              {shownRows.map((x) => (
                <button
                  type="button"
                  key={x.path}
                  data-at={JSON.stringify({ doc: x.path })}
                  class={`flowitem ${focus === x.path ? "focus" : ""}`}
                  onMouseEnter={() => setFocus(x.path)}
                  onClick={() => (
                    center(x.path, true),
                    setFocus(x.path),
                    patch({ doc: x.path, node: undefined })
                  )}
                  style={{ paddingLeft: `${8 + x.depth * 14}px` }}
                >
                  <span
                    class={`dot ${lit.changed.has(x.path) ? "amber" : x.loose ? "red" : ""}`}
                  />
                  <span style={{ minWidth: 0 }}>
                    <span class="nm" style={{ display: "block" }}>
                      {x.title}
                    </span>
                    <span class="pth" style={{ display: "block" }}>
                      {x.path}
                    </span>
                  </span>
                  <span
                    class="faint num"
                    style={{ fontSize: "var(--text-sm)" }}
                  >
                    {geo.stars.get(x.path)?.nodes ?? 0}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </aside>
      )}
    </div>
  );
}

/** The PR side's actions, each its button's key (shared/keys.ts#KEYS). */
const PR_KEYS = [
  "open",
  "merge",
  "cleanup",
  "checkout",
  "restack",
  "github",
  "link",
  "reread",
] as const;
