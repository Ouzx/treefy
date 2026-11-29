# The desktop app

```text
The desktop app: the web app's views drawn natively on GPUI, over the local server run as a sidecar (apps/desktop/src/main.rs#main)
├── 1. a launch → one app however often it's launched: a later launch hands its request to the running one and ends → apps/desktop/src/instance.rs
│     treefy-desktop review --repo <folder> --entry <id>, or the link treefy://review?repo=<abs path>&entry=<id> (apps/desktop/src/instance.rs#parse, apps/desktop/src/instance.rs#parse_url)
│     no repo named: the one around here, else the one opened last (apps/desktop/src/settings.rs#Settings)
│   ├── the running app → a socket in the runtime folder, a loopback port on Windows: it focuses the window on that repo, else opens one → apps/desktop/src/instance.rs#forward, apps/desktop/src/instance.rs#listen
│   │     the scheme registered by the installers, never by a run (apps/desktop/packaging/linux/treefy.desktop, apps/desktop/packaging/macos/Info.plist, apps/desktop/packaging/windows/treefy.iss)
│   └── the first → the GPU, the window and the sidecar start at once → apps/desktop/src/main.rs#open
│         a timing run's TREEFY_T0 and TREEFY_EXIT: when the project first shows painted (apps/desktop/src/main.rs#timing)
├── 2. the GPU → the integrated, low-power one unless the settings or TREEFY_GPU say otherwise; its drivers alone loaded → apps/desktop/src/gpu.rs#prefer
│     each GPU from /sys/class/drm, the one picked by integrated, discrete or vendor:device (apps/desktop/src/gpu.rs#pick)
│     remembered once a window drew on it: the next launch skips GL's fallback (apps/desktop/src/main.rs#Picked)
├── 3. the sidecar → treefy web --no-open --no-ui on a free port, in the repo; the same API the web app reads → apps/desktop/src/api.rs#Server
│     the CLI: TREEFY_CLI, else treefy-cli beside the app's executable, else Bun and this repo's apps/cli/treefy.ts (apps/desktop/src/api.rs#cli)
│     ready once it prints its address; gone with the app's main thread (apps/desktop/src/api.rs#Starting)
│     what it keeps answered at once, the build behind it asked for with after=<tag> (apps/desktop/src/api.rs#kept, apps/desktop/src/api.rs#after)
│     its events, a stream read on a thread of its own, to each window on that repo (apps/desktop/src/store.rs#listen)
│     the JSON as the web app reads it (apps/desktop/src/types.rs)
├── 4. a window → where it stands, as the web app's store: the project, the route, back and forward, the reviews, your review → apps/desktop/src/store.rs#Workspace
│     your review through review.json in .git/treefy: here at once, then to the server, in order (apps/desktop/src/store.rs#applied)
│     a step Ctrl or ⌘+Z takes back, quietly; toasts (apps/desktop/src/store.rs#Step)
│     a place picked for the review session's next note (apps/desktop/src/store.rs#pin)
│   ├── the shell → treefy's mark, the project and change switchers, the box's field, theme, settings, keys; the tabs, a pill under the open one → apps/desktop/src/shell.rs#Root
│   │     the keys the web app has: the box, back and forward, undo, g and a view, y, N, ⇧L, ?, Esc (apps/desktop/src/shell.rs#bind_keys)
│   ├── Overview → apps/desktop/src/views/overview.rs
│   ├── Review → apps/desktop/src/views/review.rs
│   │     its changes, a pane the Wizard holds too (apps/desktop/src/views/changes.rs#ChangesPane)
│   ├── Wizard → apps/desktop/src/views/wizard.rs
│   ├── PRs → every PR and every branch with work of its own on the stage; beside it the states kept, Find, the PR picked → apps/desktop/src/views/prs.rs#PrsView
│   │     its card: checks, conflicts, stack, names, your links drawn and removed, flows, Review it, Note it, Link it (apps/desktop/src/views/prs.rs#PrsView)
│   │     a PR news until you pick it, kept per project in looked.json beside the settings (apps/desktop/src/views/prs.rs#Looked)
│   │     its actions, each asked first in one confirm that says what will change, the inbox's too (apps/desktop/src/views/actions.rs#ask)
│   │     a dry run first and its tag after; a spinner, then a tick or the refusal in place (apps/desktop/src/views/actions.rs#Confirm)
│   │   ├── the stage → one canvas both atlases draw on: panned, zoomed, fitted; nodes glide on springs, and once still nothing draws → apps/desktop/src/views/atlas.rs#Stage
│   │   │     a press picks, two open, a drop pins in that shape until Unpin; hover lights a node, its neighbours, their lines
│   │   │     the shape picker beside the legend, kept per atlas; the zoom, Fit and Unpin (apps/desktop/src/views/atlas.rs#Stage)
│   │   │     markers, stars, cards and hubs; names on a halo, shaped once and drawn at any zoom (apps/desktop/src/views/atlas.rs#marker)
│   │   │     names measured in the atlas's fonts off the main thread (apps/desktop/src/views/atlas.rs#Measurer)
│   │   │     a timing run, TREEFY_BENCH, through the handlers the pointer runs (apps/desktop/src/views/atlas.rs#bench)
│   │   └── the shapes → radial, metro, lanes, islands and force, as the web app's graph.ts, its tests ported → apps/desktop/src/views/graph.rs#plan
│   │         hubs, each line's colour, labels cut to fit, the force shape a tick at a time, metro's lines from where their stations are
│   │         (apps/desktop/src/views/graph.rs#hubbed, apps/desktop/src/views/graph.rs#hues, apps/desktop/src/views/graph.rs#step, apps/desktop/src/views/graph.rs#track)
│   │         the two graphs, the docs' and the PRs' (apps/desktop/src/views/graph.rs#docs_graph, apps/desktop/src/views/graph.rs#prs_graph)
│   ├── Files → apps/desktop/src/views/files.rs
│   └── Docs → the tree docs on the stage, stars in radial and force, lit along the paths to a change; Light up a change, Find a flow → apps/desktop/src/views/docs.rs#DocsView
│         every doc as the root tree draws them, each a star as big as its tree (apps/desktop/src/views/docs.rs#outline, apps/desktop/src/views/docs.rs#layout)
│         a doc picked read in the side, widened for it; a slot for the doc reader (apps/desktop/src/views/docs.rs#DocsView)
│         what takes the core's parser from the server (apps/local/atlas.ts#atlasFacts)
│         the views, one module each (apps/desktop/src/views/mod.rs)
└── 5. the look → the web app's tokens in both themes, Geist, one set of motion, the app's size through every length → apps/desktop/src/theme.rs
      the settings, kept in desktop.json beside repos.json (apps/desktop/src/settings.rs)
      controls that ease on hover and give under a press, still with less motion; badges, keys, checks, menus, dialogs (apps/desktop/src/ui.rs)
      a one-line field, GPUI's own example made the app's (apps/desktop/src/input.rs)
      the web app's icons and Charmed Icons in each theme's palette, embedded (apps/desktop/src/assets.rs, apps/desktop/assets/icons.json, apps/desktop/assets/charmed.json)
      code coloured as the web app colours it: its languages, Shiki's GitHub themes (apps/desktop/src/highlight.rs, apps/desktop/assets/themes/github-light-default.json, apps/desktop/assets/themes/github-dark-default.json)
      the assets written from the web app's sources (apps/desktop/assets.ts)
      Geist and Geist Mono, under the OFL (apps/desktop/assets/fonts/Geist-Regular.ttf, apps/desktop/assets/fonts/Geist-Medium.ttf, apps/desktop/assets/fonts/Geist-SemiBold.ttf, apps/desktop/assets/fonts/Geist-Bold.ttf, apps/desktop/assets/fonts/GeistMono-Regular.ttf, apps/desktop/assets/fonts/GeistMono-Medium.ttf, apps/desktop/assets/fonts/GeistMono-SemiBold.ttf, apps/desktop/assets/fonts/OFL.txt)
```

## a launch

A launch first tries the running app's socket: if one answers, it takes the request, opens or focuses a window for it, and the new process ends before it ever starts a GPU, which is what makes a second launch open in well under 100 ms. Registering `treefy://` with the OS belongs to packaging (`apps/desktop/packaging`), never to a run on a developer's machine.

## the GPU

GPUI tries every GPU it finds on Linux, each Vulkan driver and GL, and on a laptop with two that alone costs a launch about 300 ms. So before GPUI starts, the app picks one and sets ZED_DEVICE_ID (GPUI's own), VK_LOADER_DRIVERS_SELECT (the Vulkan loader's) and __EGL_VENDOR_LIBRARY_FILENAMES (GLVND's), unless they are set already. Elsewhere the OS picks.

## the sidecar

The app draws its own UI and asks the local server for everything else, as the web app does: one server for the app, serving every repo its windows show, a later window's repo joining it as Connect a folder… does. Nothing about the data is ported: the review, the PRs, the lanes, notes and tours are the server's, so the desktop app and the web app never disagree.

## the stage

The PRs and the Docs views each hold a stage, one canvas that draws the graph in the shape picked for it, as the web app's atlas does: the plan comes off the main thread, from `views/graph.rs`, the web app's `lib/graph.ts` ported with its tests, which agrees with it to the pixel. Each node glides to its new place on a spring, the force shape steps a frame at a time while it's warm, and the view glides toward where it's aimed; once nothing moves, no frame is drawn. The canvas paints in three layers, the ground, the lines and the nodes, so GPUI orders each layer once rather than every primitive, and a name is shaped once at its own size and its glyphs drawn at the view's, a twentieth of an octave apart, so a zoom reuses their rasters. What the web app reads off the tree docs with the core's parser in the page, the server answers at /api/atlas.

## a window

Each window keeps its own place, as a browser tab does: its project, its route and its history. Your review of each change lives in review.json in .git/treefy, so a mark made here shows in the web app at once, and the other way round.

## the look

Every length goes through `theme::u`, so the app's size setting (90 to 140%) scales all of it, as the web app's CSS zoom does. The fonts are Geist and Geist Mono from the `geist` package, under the SIL Open Font License (`apps/desktop/assets/fonts/OFL.txt`).
