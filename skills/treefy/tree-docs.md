# Tree docs

A repo's flows are its docs: one tree doc per process a person would name, its `# title`, its tree, and a `## <label>` section for each node that needs more words. Write them only through treefy, a `node` or a `section` at a time, a `doc` whole when it's new or redrawn: it checks the format, draws the tree, and lists each flag with its fix.

The person reads these pages, so keep them calm:

- **A title is short, in plain words a person would say**; what the node does follows after ` ... `, in one short sentence. After a colon it's still the title, which its section, links and commands then have to spell out.
- **Code and doc references go in the node's section**, never on its line: a file and symbol (`src/upload.ts#send`) or a whole file, never a line number. The review finds them there. Two stand on the line: the function a node's cases are of, and each case's part of it. Leave an old node's until you change that node anyway.
- **Put code where it's explained:** a file no node names lands at the page's end, under no words at all.
- **Only a `[[docs/retry]]` that attaches a tree under a node stays on its line or notes**: in a section, or after `←`, it's a plain link. A rule several flows follow gets a doc of its own, linked, not copied. Every doc hangs under the root tree, `docs/index.md`, attached in the change that adds it.
- **A section says what its title doesn't**: why, when, the case that bites; never the title again.
- **Mark must-read, `①`, what the person can't leave to an agent** (money, auth, data, migrations), named by the tree's legend, `① must read`: on the highest node that needs it, as it covers all under it, never again on a child, and few in a tree. Code beside one takes no answer in place of its node.

A link into another repo starts with its name (`[[billing/docs/pay]]`) and needs it linked: when `treefy review` lists one under `## Repos to link`, find its folder on this machine and run `treefy link add <name> <folder>`; never guess a path, and when you can't find it, say so. `treefy health` lists what the root can't reach and what names nothing: that is yours too.

## Setting a repo up

`treefy init`; then find the processes a person would name from the code's ways in (routes, commands, jobs, screens, queues) and write the three to seven that change most, each attached under the root; a doc the repo has for one becomes its tree doc. Ask which nodes are must-read. Add to the repo's agent instructions: "The flows under docs/ are tree docs: read the ones that name a file before changing it, write them through treefy's verbs in the same change, and run `treefy review` before committing." Tell the person `treefy app` shows them.

In conflict in a merge or a rebase, `treefy doc merge` makes the two sides one by their nodes and stages them; what both changed, each its own way, it names and leaves to you.
