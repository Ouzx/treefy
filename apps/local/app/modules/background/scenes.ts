import type { PICTURES } from "../../store";
import { city } from "./city";
import { deep } from "./deep";
import { dunes } from "./dunes";
import { lake } from "./lake";
import { north } from "./north";
import type { Scene } from "./paint";
import { blobs, dots, grid } from "./plain";
import { wood } from "./wood";

/** treefy's own pictures, each drawn as its name is picked (store.ts#PICTURES). */
export const SCENES: Record<(typeof PICTURES)[number]["id"], Scene> = {
  blobs,
  city,
  deep,
  dots,
  dunes,
  grid,
  lake,
  north,
  ours: wood,
};
