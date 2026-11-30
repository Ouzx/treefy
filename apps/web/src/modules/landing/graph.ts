/**
 * The hero's atlas (HeroGraph.astro), alive under the pointer: the docs near it are pushed aside and spring back, the one it nears
 * lights with its links, as the app's atlas lights a node and its neighbors. Frames run only while something moves, only while the
 * hero is in view, and only where the page draws fast enough to keep its glass (glass.ts); with less motion asked for, the atlas
 * only sits there.
 */
interface Body {
  el: SVGGElement;
  id: string;
  home: { x: number; y: number };
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Where it was last drawn, and whether it moved this frame: only what moved is written, so only its part of the drawing
   * is painted again. */
  drawn: { x: number; y: number };
  moved: boolean;
}

const REACH = 190;
const PUSH = 7;
const SPRING = 0.07;
const DAMP = 0.8;
const NEAR = 46;

const alive = (svg: SVGSVGElement, area: HTMLElement) => {
  const bodies: Body[] = [
    ...svg.querySelectorAll<SVGGElement>("[data-node]"),
  ].map((el) => {
    const x = Number(el.dataset.x);
    const y = Number(el.dataset.y);
    return {
      drawn: { x, y },
      el,
      home: { x, y },
      id: el.dataset.node ?? "",
      moved: false,
      vx: 0,
      vy: 0,
      x,
      y,
    };
  });
  const byId = new Map(bodies.map((body) => [body.id, body]));
  const links = [
    ...svg.querySelectorAll<SVGLineElement>("line[data-from]"),
  ].map((el) => ({
    el,
    from: byId.get(el.dataset.from ?? ""),
    to: byId.get(el.dataset.to ?? ""),
  }));
  let pointer: { x: number; y: number } | undefined;
  let running = false;
  let seen = true;
  let hot: Body | undefined;

  const light = (body: Body | undefined) => {
    if (body === hot) {
      return;
    }
    hot?.el.classList.remove("hot");
    body?.el.classList.add("hot");
    for (const link of links) {
      link.el.classList.toggle(
        "hot",
        Boolean(body) && (link.from === body || link.to === body)
      );
    }
    hot = body;
  };

  const tick = () => {
    let moving = false;
    let nearest: Body | undefined;
    let best = NEAR;
    for (const body of bodies) {
      let fx = (body.home.x - body.x) * SPRING;
      let fy = (body.home.y - body.y) * SPRING;
      if (pointer) {
        const dx = body.x - pointer.x;
        const dy = body.y - pointer.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d < REACH) {
          const k = (1 - d / REACH) ** 2 * PUSH;
          fx += (dx / d) * k;
          fy += (dy / d) * k;
        }
        if (d < best) {
          best = d;
          nearest = body;
        }
      }
      body.vx = (body.vx + fx) * DAMP;
      body.vy = (body.vy + fy) * DAMP;
      body.x += body.vx;
      body.y += body.vy;
      if (Math.abs(body.vx) + Math.abs(body.vy) > 0.02) {
        moving = true;
      }
      body.moved =
        Math.abs(body.x - body.drawn.x) + Math.abs(body.y - body.drawn.y) > 0.1;
      if (body.moved) {
        body.drawn = { x: body.x, y: body.y };
        body.el.setAttribute(
          "transform",
          `translate(${body.x.toFixed(1)} ${body.y.toFixed(1)})`
        );
      }
    }
    for (const { el, from, to } of links) {
      if (from && to && (from.moved || to.moved)) {
        el.setAttribute("x1", from.x.toFixed(1));
        el.setAttribute("y1", from.y.toFixed(1));
        el.setAttribute("x2", to.x.toFixed(1));
        el.setAttribute("y2", to.y.toFixed(1));
      }
    }
    light(nearest);
    if ((moving || pointer) && seen) {
      requestAnimationFrame(tick);
    } else {
      running = false;
    }
  };
  // Where the page drew glass in software and took it lite (glass.ts), the atlas rests: any change to it repaints it whole
  const wake = () => {
    if (
      !running &&
      seen &&
      !document.documentElement.classList.contains("lite")
    ) {
      running = true;
      requestAnimationFrame(tick);
    }
  };

  // The pointer over the hero, in the atlas's own units; frames run while it moves, then until the docs settle
  let idle = 0;
  area.addEventListener(
    "pointermove",
    (event) => {
      if (event.pointerType !== "mouse" && event.pointerType !== "pen") {
        return;
      }
      const matrix = svg.getScreenCTM()?.inverse();
      if (!matrix) {
        return;
      }
      const at = new DOMPoint(event.clientX, event.clientY).matrixTransform(
        matrix
      );
      pointer = { x: at.x, y: at.y };
      clearTimeout(idle);
      idle = window.setTimeout(() => {
        pointer = undefined;
      }, 900);
      wake();
    },
    { passive: true }
  );
  area.addEventListener("pointerleave", () => {
    pointer = undefined;
  });
  new IntersectionObserver((entries) => {
    seen = entries.some((entry) => entry.isIntersecting);
    if (seen) {
      wake();
    }
  }).observe(area);
};

const svg = document.querySelector<SVGSVGElement>("[data-graph]");
const area = svg?.closest<HTMLElement>(".hero");
if (svg && area && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
  alive(svg, area);
}
