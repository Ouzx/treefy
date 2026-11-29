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
│   │     y opens the next branch or worktree whose turn is yours, each review read first (apps/desktop/src/views/inbox.rs#next_yours)
│   │     the bell: while on, the PRs and the notes read every 20 seconds; an agent's new commits, a failing check or an answer chime and tell
│   │     (apps/desktop/src/views/bell.rs#TurnBell, apps/desktop/src/views/bell.rs#Bell, apps/desktop/src/views/bell.rs#turns, apps/desktop/src/views/bell.rs#answered)
│   │     a toast in front, else the system's notification, pressed to open what it's about; on or off kept (apps/desktop/src/views/inbox.rs#Kept)
│   │     the web app's chime made as a WAV and played by the system's player; its inline glyphs drawn (apps/desktop/src/views/bell.rs#chime, apps/desktop/src/views/bell.rs#glyph)
│   ├── Overview → what's next, as the web app's: the inbox, where work stands, the recent commits, the health and the atlas's place → apps/desktop/src/views/overview.rs#OverviewView
│   │     one list for the page, the right column beside it, so hundreds of branches scroll as five do; a thin scrollbar (apps/desktop/src/views/overview.rs#Page)
│   │     made again only when the store, a fold, the theme or the width changes, never for a frame of motion (apps/desktop/src/views/overview.rs#Item)
│   │     the numbers that need trees parsed from the server, /api/facts and /api/units (apps/desktop/src/views/overview.rs#Facts)
│   │     the small atlas's place, for the docs atlas to draw in (apps/desktop/src/views/overview.rs#mini_atlas)
│   │     a timing or screenshot run's steps, TREEFY_BENCH_OVERVIEW (apps/desktop/src/views/overview.rs#OverviewView)
│   │   ├── the inbox → by whose move each change waits on, why, and what's next, the web app's own rules with its tests → apps/desktop/src/views/inbox.rs#sort_of
│   │   │     each branch and worktree with its PR, then each PR with none (apps/desktop/src/views/inbox.rs#rows_of); the empty sections in a line (apps/desktop/src/views/inbox.rs#group_of)
│   │   │     whose turn and why (apps/desktop/src/views/inbox.rs#turn_of); the revision a change is at, the web app's hash (apps/desktop/src/views/inbox.rs#rev_of, apps/desktop/src/views/inbox.rs#hash)
│   │   │     Merge when ready, Clean up and Review in a worktree through the PR side's confirms (apps/desktop/src/views/actions.rs#ask)
│   │   │     a PR changed since you looked, kept in kept.json beside the settings (apps/desktop/src/views/inbox.rs#is_news, apps/desktop/src/views/inbox.rs#look)
│   │   │     a review's numbers, the times rows say, the words (apps/desktop/src/views/inbox.rs#stats, apps/desktop/src/views/inbox.rs#ago, apps/desktop/src/views/inbox.rs#plural)
│   │   │     read again as the server tells a change, a pass at most every three seconds, as the store reads them (apps/desktop/src/store.rs#on_event)
│   │   ├── where work stands → git log --graph on its side, a lane each, lit under the pointer, opened pressed → apps/desktop/src/views/lanes.rs#LaneGraph
│   │   │     laid out as the web app lays it out (apps/desktop/src/views/lanes.rs#layout); drawn on a canvas, still with less motion
│   │   │     a lane for uncommitted changes alone stands for its worktree (apps/desktop/src/views/inbox.rs#lane_entry)
│   │   └── read ahead on intent → a row the pointer rests on 65 ms has its review read; leaving first cancels it → apps/desktop/src/views/inbox.rs#rest
│   │         one pointer for the app (apps/desktop/src/views/inbox.rs#Intent, apps/desktop/src/views/inbox.rs#leave)
│   ├── Review → apps/desktop/src/views/review.rs
│   │     its changes, a pane the Wizard holds too (apps/desktop/src/views/changes.rs#ChangesPane)
│   ├── Wizard → apps/desktop/src/views/wizard.rs
│   ├── PRs → apps/desktop/src/views/prs.rs
│   │     its actions, asked first, the inbox's too (apps/desktop/src/views/actions.rs#ask)
│   ├── Files → apps/desktop/src/views/files.rs
│   └── Docs → apps/desktop/src/views/docs.rs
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

## a window

Each window keeps its own place, as a browser tab does: its project, its route and its history. Your review of each change lives in review.json in .git/treefy, so a mark made here shows in the web app at once, and the other way round.

## Overview

The page is one list of items: the hero, the numbers, each section's header and each of its rows, the lanes, the recent commits. Only what's on screen is drawn, so a repo with five hundred branches opens and scrolls as one with five; beside the inbox, the health and the atlas's place follow the list as it scrolls. What the web app works out from parsed trees, the server answers: `/api/facts` for the numbers and the health, `/api/units` for whether every change of a review is marked. The rules that sort the inbox, whose turn it is and what a lane opens are the web app's, ported with its tests (`apps/desktop/src/views/inbox.rs`).

## the inbox

Each change sits in the first section whose rule fits, as the web app's inbox says: merged lately, the agent's turn, in progress as a draft, ready to merge, in progress again, else your turn. Its row says why, and offers its next step; Merge when ready, Clean up and Review in a worktree go through the PR side's confirms. A worktree's revision is the web app's hash of its files as the browser writes them, so a look or a verdict given in either app holds in the other.

## where work stands

Each lane is laid out as the web app lays it out, from `/api/lanes`, and drawn by hand: its line draws in, its commits pop on after it, a dashed ring turns for uncommitted changes, a few times a second, as what moves on its own on the page does.

## the look

Every length goes through `theme::u`, so the app's size setting (90 to 140%) scales all of it, as the web app's CSS zoom does. The fonts are Geist and Geist Mono from the `geist` package, under the SIL Open Font License (`apps/desktop/assets/fonts/OFL.txt`).
