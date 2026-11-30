# The landing page

```tree
The landing page: one page at `/` that shows treefy at work, its trees written in the treefy format and drawn by treefy's own core, its sections the app's own views, each one usable (ADR-040, ADR-047, ADR-050)
├── 1. the page → the hero, then the parts hang from the page's rail, each a section with a title and a line; every visitor gets the same HTML, so it is cached for all ← see [[docs/flows/http-cache]] → apps/web/src/pages/index.astro
│   ├── a part → its anchor, title and text slot, with a dot on the rail → apps/web/src/modules/landing/Section.astro
│   └── the rail → each part's dot is checked as its title passes the middle of the window, never for the parts above where the page opened; a dot is a button too → apps/web/src/modules/landing/rail.ts
├── 2. the hero → what treefy does in a line, the install for the visitor's system, a download and a Try link, then the stage ← see [[docs/downloads]], [[docs/try]] → apps/web/src/modules/landing/Hero.astro
│   ├── the install line → a shell's for Linux and macOS, PowerShell's for Windows, the three systems named by their marks; a script picks the visitor's first, on their side only → apps/web/src/modules/landing/Install.astro
│   ├── which system → the visitor's, from their browser; macOS when it says none of the three → apps/web/src/modules/landing/os.ts
│   ├── the backdrop → plain; under a mouse, a faint grid shows around the pointer and fades as it leaves → apps/web/src/modules/landing/hero.ts
│   └── the stage → treefy at work on a made-up repo, played by a drawn cursor → apps/web/src/modules/landing/Stage.astro
│       ├── what plays → Claude runs `treefy review` (the CLI's own words), its reply draws the change as a tree, Review in treefy brings the app forward, and the cursor reviews the change: picks a node, checks its change, folds a node, answers the flag, approves
│       ├── the player → glides, hovers and presses through the review's own handlers; the visitor's own presses on the scene never reach it → apps/web/src/modules/landing/stage.ts
│       ├── the steps → buttons under the scene: a press ends the play in hand and the loop goes on from that step's start, back or forward
│       └── when → only in view and with the tab shown; with less motion asked for it holds one still frame
├── 3. one change, three ways → A to Z by file, by the flow it changes, and on the agent's tour, each the visitor's to use; the page opens by flow → apps/web/src/modules/landing/Grouped.astro
│   ├── the tour → the app's Wizard a step at a time: Back, Mark reviewed, any step from the list → apps/web/src/modules/landing/grouped.ts
│   └── by flow → the review view below
├── 4. what agents write → a reply, a doc and a PR as an agent tends to write them, beside the tree the skill asks for, with both word counts; pointing at a line lights the words it stands for → apps/web/src/modules/landing/Shorter.astro
├── 5. who it is for → a tree of the audience, in messages ← see [[docs/flows/i18n]]
├── 6. a flow beside its code → pick a node and the lines of the symbols it names light; pick a line and the nodes that explain it light → apps/web/src/modules/landing/FlowDemo.astro
├── 7. a review → a change read node by node as the app's Review shows it: the bar, the flow as a diff tree, each change under the nodes that explain it, and the code no node explains with a check of its own → apps/web/src/modules/landing/ReviewView.astro
│   ├── the checks → a change is reviewed or not; a node is done once every change it explains is, a pie while some are; every change reviewed opens Approve → apps/web/src/modules/landing/review.ts
│   └── drawn still → the same view is the hero's window, where its controls are spans pressed by the player
├── 8. the map of PRs → the app's metro shape: main as a trunk, each PR a station on a line of its own; pointing at a station or its row lights its line → apps/web/src/modules/landing/AtlasDemo.astro
├── 9. notes to an agent → the app's review session, and the agent reading them with `treefy notes` and answering with `--resolve`; a note added here stays in the browser → apps/web/src/modules/landing/SessionDemo.astro
├── 10. the Claude plugin → a reply with its tree drawn as the plugin draws it, usable, beside what the skill has Claude do and the three ways to install it → apps/web/src/modules/landing/ClaudeDemo.astro
│   ├── the tree → fold by a badge or a dot, filter by the legend, highlight a row; a marker's pill filters too → apps/web/src/modules/landing/ReplyTree.astro
│   └── its handlers → apps/web/src/modules/landing/reply.ts
├── 11. the parts → treefy's own parts as a tree, folding
├── 12. try it → each example a link to its preview, in a tab of its own, with no prefetch because a page is a few megabytes and an open is counted ← see [[docs/try]]
├── 13. download → three ways off one root: one line for the CLI and the app, a release's binary for each system, the source ← see [[docs/downloads]] → apps/web/src/modules/landing/Download.astro
├── 14. questions → what a visitor asks before installing, a tree whose nodes open one at a time; native disclosure, so the keyboard and screen readers get it as they get any → apps/web/src/modules/landing/Questions.astro
├── 15. free → the license in a tree, with links to the license page, the source and how to cite ← see [[docs/site]]
├── 16. the made-up repo → `shoebox`, a photo backup app whose agents send batches, retry and resume; nothing in it is real work → apps/web/src/modules/landing/samples.ts
│   ├── the trees → messages, written in the treefy format ← see [[docs/flows/i18n]]
│   ├── its code → colored on the server in GitHub's colors, because a highlighter writes inline styles the CSP refuses → apps/web/src/modules/landing/code.ts
│   └── markup for it → apps/web/src/modules/landing/Code.astro
└── 17. the page's touches → a few small scripts the page loads once
    ├── glass → a surface answers the pointer, and blurs only where frames keep up → apps/web/src/modules/landing/glass.ts
    ├── folding and keys → the shared tree scripts ← see [[docs/site]]
    ├── rows' rails → the lines of a row as Tidy draws them, for the server and the browser → apps/web/src/modules/landing/rails.ts#railsOf
    └── the review's and the app's looks → copies of the app's and the plugin's, changed by hand when they change
```

Whole files, for a change outside the symbols the nodes name:

- `apps/web/src/modules/landing/rails.ts`

## the stage

Three phases play in a loop: the agent, Claude, the app. Time runs only while the stage is in view, and below a 50rem stage one window shows at a time. The scene is hidden from screen readers, which read the steps and the description instead. The visitor's own control in the section below is the same view, which they press themselves.

## a review

The review's sample is the stage's: a change to `samples.ts` or to the review messages shows in both. The app's Preact components are not imported: the page draws their look by hand.

## the made-up repo

`samples.ts` holds the code each flow names, which nodes each line belongs to (by their order in the trees), the parts of one change, and its PRs; the stations and lines of the map are there too.
