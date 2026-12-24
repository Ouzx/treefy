import { computed } from "@preact/signals";
import { worksOf } from "@treefy/core";

import { allPrs } from "./prs";
import { tasksHere } from "./tasks";

/** The project's pieces of work in the order to merge them, by its PRs and what the agents say, as last read (packages/core/src/works.ts). */
export const works = computed(() => worksOf(allPrs.value, tasksHere()));
