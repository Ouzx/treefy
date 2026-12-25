# treefy

```tree
Legend: ① must read
treefy: review what agents change by the flows it touches, kept as plain-text trees beside the code
├── Who it is for → your agents write the code, you review it
├── Reading a tree → [[docs/tree]]
├── A tree in a reply → [[docs/reply]]
├── Changing code → [[docs/change]]
├── A pull request's flow → [[docs/pr]]
├── ① Reviewing a change → [[docs/review]]
├── ① The app → [[docs/web]]
├── ① Notes and tours → [[docs/notes]]
├── ① Tasks: the work here across repos, in the order to merge it → [[docs/tasks]]
├── ① Agents' tools: the skill, the CLI and treefy mcp → [[docs/agents]]
├── The repo, its parts and their tooling → [[docs/repo]]
├── The site at treefy.ouzx.me
│   ├── The landing page → [[docs/landing]]
│   ├── Its own parts: the layout, the look, the theme, the trees → [[docs/site]]
│   ├── A preview at /try → [[docs/try]]
│   ├── ① Publishing the previews → [[docs/publish-previews]]
│   ├── ① Downloads and clicks, counted → [[docs/downloads]]
│   └── The README's pictures → [[docs/pictures]]
├── The site's Workers and packages, as Orkide keeps them → [[docs/flows/index]]
├── ① Releasing: the CLI as one binary, the install script → [[docs/release]]
├── Records
│   ├── Decisions, each context, decision and consequence → [[docs/decisions]]
│   ├── ① Operations: production, local setup, secrets and the day-to-day work → [[docs/operations]]
│   ├── Media: the site's pictures and the README's, and how they are made → [[docs/media-prompts]]
│   ├── ① Security: the gates in code and at the edge → [[docs/security]]
│   ├── Analysis log: Lighthouse and accessibility runs → [[docs/analysis]]
│   ├── Roadmap → [[docs/roadmap]]
│   ├── Deslop → [[docs/deslop]]
│   └── The UI kit
│       ├── Design system → [[packages/ui/DESIGN_SYSTEM]]
│       └── Components → [[packages/ui/components]]
└── The design, and why it is so → [[design/README]]
```

This is the root tree: every other flow hangs under one of its nodes, and opens there in place.

## Who it is for

Two users, each with one place:

- **The person who reviews** uses the app, for reading and judging alone. Review speed is their bottleneck, and their focus is one small window: nothing distracts them while they read, no tiny important detail gets past them, and they never need to leave the app. A thing is in the app because they need it to judge the change; anything else, or a second way to do the same, isn't.
- **Their agent** uses the command, for everything else: the health of the docs, the links, the counts, the warnings, the writing. It reads all the app knows, and can read, add, change and delete whatever it keeps, one piece at a time. One limit, on purpose: the person's checks, their verdict and what they have seen are their signature, and no command sets them.

So a change to treefy is measured by one question for each of them: is the review faster and calmer, with nothing missed? Does the agent get it from one command?
