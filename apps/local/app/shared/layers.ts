/**
 * What floats over the page, in the order it opened: the tour, a dialog, the settings, the box, a peek, a menu, a popover, the review
 * session. Esc closes the top one alone, and a click outside the top one closes it alone when it closes so; with none open, Esc is
 * the page's, which backs out of what's picked. So Settings opened during the tour closes first, whatever opened which.
 */
export interface Layer {
  /** Closes it: `outside` when a press outside it asks, not Esc. */
  close: (outside?: boolean) => void;
  /** Whether a click there is inside it; a layer without one doesn't close on a click outside. */
  holds?: (target: unknown) => boolean;
}

export function layers() {
  const stack: Layer[] = [];
  return {
    /** Puts a layer on top; the function returned takes it off, wherever it is by then. */
    open(l: Layer) {
      stack.push(l);
      return () => {
        const i = stack.lastIndexOf(l);
        if (i !== -1) {
          stack.splice(i, 1);
        }
      };
    },
    /** Esc: the top layer closed, and true; false when there is none, so the page backs out. */
    esc() {
      const top = stack.at(-1);
      top?.close();
      return !!top;
    },
    /** A press somewhere: the top layer closed when it's outside it and the layer closes so, and true. */
    outside(target: unknown) {
      const top = stack.at(-1);
      if (top?.holds && !top.holds(target)) {
        top.close(true);
        return true;
      }
      return false;
    },
    size: () => stack.length,
  };
}
