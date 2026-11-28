import type { ClientModule } from "claude-code";

import type { View } from "./state";
import { keys, START, view } from "./view";
import type { Act, Block } from "./view";

/**
 * A tree block's view on the terminal and the desktop app: its state kept here between redraws, and the keys.
 * The clipboard is the hooks module's: a copy goes there as a post.
 */
const Tree: ClientModule<Block, View> = (block, surface) => {
  const act: Act = (fn) => surface.setState(fn(surface.state ?? START));
  surface.onKey((key) => act((s) => keys(block.src, s, key)));
  return view(surface.elements, block, surface.state ?? START, act, (text) =>
    surface.post({ copy: text })
  );
};

export default Tree;
