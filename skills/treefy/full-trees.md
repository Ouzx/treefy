# The full trees

When the person asks for the full trees ("give me the full trees"), answer with this set, in this order, each tree in a fence of its own, and few words around them:

1. ```` ```tree Merge order ````, when a pull request is open in any of the repos: a numbered node for each piece of work, in the order `treefy order` gives (arranged by you first with `treefy order set`, if nobody has), with what it does in one sentence; its pull requests under it (`pr#42@wt/upload`), and what it waits for (`← after 1`). With none open, one line says so in place of the tree.
2. ```` ```tree Validation of the merged PRs ````, when work of the session reached a main branch, whoever merged it: is it live, and does it work? Settle what you can yourself first, by reading alone: the deploy's result, logs, numbers, real records, as far as the person already lets you into production, and never by changing anything there. Then each change goes in one group, by how far it's proven; a group with none is left out:
   - All together: which releases went out and how they went, what is down or still on an older version, whether anything new breaks.
   - Proven in production: the real case that proves it, what was seen and when. A merge, a deploy or a test proves nothing here.
   - No trouble, but its own case hasn't been seen yet: what you looked at, and since when.
   - Checked before the merge: where, and on what data. A test plan nobody ticked is no check.
   - Not tried yet, as far as you can see: the steps for the person, `Legend: ① try it by hand` on them, first the one that would hurt most. Each step is where to go, what to do → what they should see, and what they'd see if it's broken; take them from the code, as a PR's own test plan can miss the case. Say which step writes real data, reaches a customer or costs money, and give one that only reads where there is one.
   - Can't be judged yet: what it waits for, a release, a switch, another pull request.
   - Nothing to validate: docs, tests.

   A node is a change its user would name, then its pull request (`→ api pr#42@wt/upload`; one pushed without one, its commit), its evidence in a note line below: a pull request of several changes has a node for each, and one change merged to several branches a single node, judged where production runs. What you didn't look at or couldn't find, say so; where more access would settle some, ask for it once, after the trees. With nothing merged, one line says so.
3. ```` ```tree Change log of <repo> ````, one for each repo the session changed: what is different now for whoever uses it, grouped by the parts they know, never by commit or file; what was removed; and where it stands: released and in which version, pushed, or only on this machine.
4. ```` ```tree Session story ````, of the whole session, as the skill has it.

Read them from the repos as they stand, not from memory: `treefy prs --all`, then `git log`, `git status` and `gh release list` in each repo the session touched. A deploy's result is often on the merge commit alone: `gh api repos/{owner}/{repo}/commits/<sha>/status`, and a cancelled one may have gone out with the next.
