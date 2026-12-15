# The landing page

```tree
The landing page: one page at `/` that shows treefy at work, its trees written in the treefy format and drawn by treefy's own core, its sections the app's own views, each one usable (ADR-040, ADR-047, ADR-050)
├── 1. The page → the hero, then the parts hang from the page's rail, each a section with a title and a line; every visitor gets the same HTML, so it is cached for all ← see [[docs/flows/http-cache]] → apps/web/src/pages/index.astro
│   ├── A part → its anchor, title and text slot, with a dot on the rail → apps/web/src/modules/landing/Section.astro
│   └── The rail → each part's dot is checked as its title passes the middle of the window, never for the parts above where the page opened; a dot is a button too → apps/web/src/modules/landing/rail.ts
├── 2. The hero → what treefy does in a line, the install for the visitor's system, a download and a Try link, then the stage ← see [[docs/downloads]], [[docs/try]] → apps/web/src/modules/landing/Hero.astro
│   ├── The install line → a shell's for Linux and macOS, PowerShell's for Windows, the three systems named by their marks; a script picks the visitor's first, on their side only → apps/web/src/modules/landing/Install.astro
│   ├── Which system → the visitor's, from their browser; macOS when it says none of the three → apps/web/src/modules/landing/os.ts
│   ├── The backdrop → plain; under a mouse, a faint grid shows around the pointer and fades as it leaves → apps/web/src/modules/landing/hero.ts
│   └── The stage → treefy at work on a made-up repo, played by a drawn cursor → apps/web/src/modules/landing/Stage.astro
│       ├── What plays → Claude runs `treefy review` (the CLI's own words), its reply draws the change as a tree, Open in treefy brings the app forward, and the cursor reviews the change: picks a node, checks its change, folds a node, answers the flag, approves
│       ├── The player → glides, hovers and presses through the review's own handlers; the visitor's own presses on the scene never reach it → apps/web/src/modules/landing/stage.ts
│       ├── The steps → buttons under the scene: a press ends the play in hand and the loop goes on from that step's start, back or forward
│       └── When → only in view and with the tab shown; with less motion asked for it holds one still frame
├── 3. One change, three ways → meter-ingest's change, a Python pipeline's: A to Z by file, each file opening to its code, by the flow it changes, and on the agent's tour, each the visitor's to use; the page opens by flow → apps/web/src/modules/landing/Grouped.astro
│   ├── The checks and the tour → a check is the change's, as the app's are, so it counts in all three: A to Z's check and the tour's Mark reviewed press the flow's own; the tour is the app's Wizard a step at a time: Back, Mark reviewed, any step from the list → apps/web/src/modules/landing/grouped.ts
│   └── By flow → the review view below, Picked and All with it
├── 4. What agents write → a reply, a doc and a PR as an agent tends to write them, beside the tree the skill asks for, with both word counts; pointing at a line lights the words it stands for → apps/web/src/modules/landing/Shorter.astro
├── 5. Who it is for → a tree of the audience, in messages ← see [[docs/flows/i18n]]
├── 6. A flow beside its code → moorline's config loading, a Rust CLI's: pick a node and the lines of the symbols it names light; pick a line and the nodes that explain it light; the arrows and Enter walk the code too; its steps fold; its options, its must-read node and a stale name drawn as the app draws them → apps/web/src/modules/landing/FlowDemo.astro
├── 7. A review → orders-api's change, a Go webhook's, read node by node as the app's Review shows it: the bar, the flow as a diff tree, the changes of the node picked, and the code no node explains with a check of its own → apps/web/src/modules/landing/ReviewView.astro
│   ├── The checks → a change is reviewed or not; a node is done once every change it explains is, a pie while some are; every change reviewed opens Approve; a change pressed lights the nodes that explain it → apps/web/src/modules/landing/review.ts
│   ├── Picked and All → as the app's changes pane: Picked, the default, lists a node's own changes, the flow's root or none picked every change the flow explains, the code no node explains its own; All every change, the node's lit → apps/web/src/modules/landing/review.ts#listed
│   ├── Your agent's calls → a pre-review's ✗, ? and ✓ by place, each its mark beside your check, on a node and on a change, in its call's colour, its words on hover; the legend under it names all three → apps/web/src/modules/landing/samples.ts#preReview
│   ├── The tree motions → W and S move the pick, Space marks it, Enter twice within 400 ms marks the whole node, Backspace twice unmarks it, as the app's Review takes them → apps/web/src/modules/landing/motions.ts#bindMotions
│   │     only while the demo has focus, a click into it or a Tab to it: its own listener, never the page's; a button keeps its Space and Enter
│   │     a strip of caps at its foot, inside its frame, names them, each pressed as its key is; the legend of your check and your agent's mark beside, each a unit that wraps whole
│   ├── Drawn still → the same view is the hero's window, where its controls are spans pressed by the player; the hero and the view by flow have no calls and no keys
│   ├── The Wizard's order → a part of its own after it: the same change's steps as the app's Wizard walks them with no tour, the pre-review's ✗, then its ?, then by weight, its ✓ last, each saying why; drawn still → apps/web/src/modules/landing/Wizard.astro
│   └── Diff → a part of its own after the Wizard's: PR reviews better than GitHub's, flows or not; the same change file by file as the app's Diff tab lays it out, in a repo with no tree docs yet: Review's bar with the verdict and the files reviewed, a line offering to set treefy up, a card a file in the order of the files' list beside them, each with your check, your agent's call, what changed since your review and a note; drawn still → apps/web/src/modules/landing/Diff.astro
│         under it a line on what the app is made for, reading code: its scale, line height, fonts, colors, diff colors, glass and sounds tuned for a review (packages/i18n/messages/en.json)
├── 8. The map of PRs → the app's metro shape: main as a trunk, each PR a station on a line of its own; pointing at a station or its row lights its line → apps/web/src/modules/landing/AtlasDemo.astro
├── 9. Notes to an agent → the app's review session, and the agent reading them with `treefy notes` and answering with `--resolve`; a note added here stays in the browser → apps/web/src/modules/landing/SessionDemo.astro
├── 10. The Claude plugin → a reply with its tree drawn as the plugin draws it, usable, beside what the skill has Claude do and the three ways to install it → apps/web/src/modules/landing/ClaudeDemo.astro
│   ├── The tree → fold by a badge or a dot, filter by the legend, highlight a row; a marker's pill filters too → apps/web/src/modules/landing/ReplyTree.astro
│   └── Its handlers → apps/web/src/modules/landing/reply.ts
├── 11. The parts → treefy's own parts as a tree, folding
├── 12. Try it → each example a link to its preview, in a tab of its own, with no prefetch because a page is a few megabytes and an open is counted ← see [[docs/try]]
├── 13. Download → three ways off one root: one line for the CLI and the app, a release's binary for each system, the source ← see [[docs/downloads]] → apps/web/src/modules/landing/Download.astro
├── 14. Questions → what a visitor asks before installing, a tree whose nodes open one at a time; native disclosure, so the keyboard and screen readers get it as they get any → apps/web/src/modules/landing/Questions.astro
├── 15. Free → the license in a tree, with links to the license page, the source and how to cite ← see [[docs/site]]
├── 16. The made-up repos → each part a project of its own in a language of its own, every name made up: shoebox (TypeScript) the hero's and the rest of the page's, moorline (Rust) the flow's, orders-api (Go) the review's, the Wizard's and Diff's, meter-ingest (Python) the three ways' → apps/web/src/modules/landing/samples.ts#reviews
│   ├── The trees → messages, written in the treefy format ← see [[docs/flows/i18n]]
│   ├── Its code → colored on the server in GitHub's colors, by the language its file's extension names, because a highlighter writes inline styles the CSP refuses → apps/web/src/modules/landing/code.ts
│   └── Markup for it → a long line wraps, hanging under its own indent, its number and mark on its first row; never a sideways scroll → apps/web/src/modules/landing/Code.astro
└── 17. The page's touches → a few small scripts the page loads once
    ├── Glass → a surface answers the pointer, and blurs only where frames keep up → apps/web/src/modules/landing/glass.ts
    ├── Folding and keys → the shared tree scripts ← see [[docs/site]]
    ├── rows' rails → the lines of a row as Tidy draws them, for the server and the browser → apps/web/src/modules/landing/rails.ts#railsOf
    └── The review's and the app's looks → copies of the app's and the plugin's, changed by hand when they change
```

Whole files, for a change outside the symbols the nodes name:

- `apps/web/src/modules/landing/rails.ts`

## The stage

Three phases play in a loop: the agent, Claude, the app. Time runs only while the stage is in view, and below a 50rem stage one window shows at a time. The scene is hidden from screen readers, which read the steps and the description instead. The visitor's own control in the section below is the same view, which they press themselves.

## A flow beside its code

Its node 4 names moorline's `from_env` in `env.rs`, which the code calls `apply_env` now: picked, it lights nothing and the line under the tree says why, as the review's stale flag would. A node that names no code of its own, an option or an unknown key, is given the lines of its parent's symbol that do what it says, by hand in `samples.ts`, so each lights its own line.

## A review

The review's sample is orders-api's change, a Go webhook taught to apply each payment event once; the hero's window draws the same view on shoebox's change, the story the owner kept, so a change to one sample leaves the other as it was (`sample` on ReviewView). The app's Preact components are not imported: the page draws their look by hand.

The section's view is the only one with your agent's calls and the keys (`calls` and `keys` on ReviewView): the hero plays the review story the owner kept, and the view by flow is meter-ingest's change laid out, so neither grows marks or keys. The calls are a pre-review's, one a place, made up with the rest of orders-api; the Wizard's order below walks the same ones, and Diff marks the same files. A mark takes its call's colour as the app's do (ADR-112), ✓ orchid, ? amber, ✗ red, the spark always your agent's; the landing's e2e holds each glyph at 3:1 or more on its ground in both themes. The keys are the app's tree motions, cut to the four the demo needs, and the demo takes them only with focus, so W, S, Space, Enter and Backspace stay the page's everywhere else. Less motion asked for keeps every key and mark, without the caps' dips and the rows' blinks.

Round 13, the owner on the homepage: the app shows only the related changes of the node picked, the demo showed every one. The views the visitor presses, this one and the view by flow, now list them as the app's Review does, Picked by default and All beside it (`listed` in review.ts): a node its own, the flow's root or none picked every change the flow explains, the code no node explains its own, where Picked and All don't apply, as in the app. A node with no change of its own says so. With none picked the page opens on the flow's changes, so the code no node explains waits for its row or All, as it does in the app. The hero's window keeps every card: its story checks the code no node explains with a node picked. The strip of keys moved inside the demo's frame, at its foot, so the focus ring holds both; the keys and the legend each wrap whole onto a line of their own, left-aligned.

## Diff

The demo is the app's Diff tab (ADR-110) in a repo with no tree docs, the case its words promise: the review above shows the same change by its flows, so this one shows it without them, with no flag for code no node explains. Its cards are drawn with ReviewView's classes, which the page always holds, beside a few of its own; the files' list shows beside them once the view is 50rem wide, as the app hides it on a narrow window. The change's own tree doc, the webhooks flow, stays Review's, so the list holds the code alone, as the app's does. Nothing in it is pressed: Diff's keys and checks are Review's, which the review above takes.

## The made-up repos

The owner asked for real-life examples, not one made-up repo in every part (round 11): each part has a project of its own, its repo and language named beside its title. `samples.ts` holds each one's code, which nodes each line or change belongs to (by their order in the trees), the parts of one change, a pre-review's calls, and shoebox's PRs, whose stations and lines the map draws. Their names are made up, and nothing in them is real work.
