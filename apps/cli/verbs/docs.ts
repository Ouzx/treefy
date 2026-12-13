import { docsNaming } from "@treefy/core";
import { io } from "@treefy/local/shared/io";

import { docsMarkdown } from "../shared/body";

/** The tree docs in a repo, each with its title; given files (from its top), only the docs whose nodes name one, each with those nodes and the references that name them. */
export async function docs(top: string, paths: string[]) {
  return docsMarkdown(await docsNaming(io, top, paths));
}
