# Orkide's flows

```tree
Orkide's flows: every process a person would name, grouped by area, each one a tree doc that names the code it runs
├── the API
│   ├── a request through it → [[docs/flows/api-request]]
│   ├── its errors → [[docs/flows/errors]]
│   ├── its logs → [[docs/flows/logging]]
│   ├── types derived from the tables → [[docs/flows/types-contract]]
│   ├── feature flags → [[docs/flows/feature-flags]]
│   ├── the cache and its purge → [[docs/flows/http-cache]]
│   ├── background jobs → [[docs/flows/jobs]]
│   └── scheduled work → [[docs/flows/scheduled]]
├── people and data
│   ├── sign-in and roles → [[docs/flows/auth]]
│   ├── the database → [[docs/flows/database]]
│   └── no address is kept → [[docs/flows/visitor-privacy]]
├── content
│   ├── publishing a post or a project → [[docs/flows/publishing]]
│   ├── a document's body → [[docs/flows/rich-text]]
│   ├── categories and tags → [[docs/flows/taxonomy]]
│   ├── media upload and serving → [[docs/flows/media]]
│   ├── the site's own words → [[docs/flows/site-content]]
│   └── strings and languages → [[docs/flows/i18n]]
├── visitors
│   ├── a request through the web Worker → [[docs/flows/web-request]]
│   ├── search and agents → [[docs/flows/seo-discovery]]
│   ├── the contact module → [[docs/flows/contact]]
│   ├── traffic analytics → [[docs/flows/analytics]]
│   └── live visitors → [[docs/flows/live-visitors]]
├── the admin console → [[docs/flows/admin]]
├── the look
│   ├── the Blueprint skin, which the dashboard keeps → [[docs/flows/skin]]
│   └── brand and static media → [[docs/flows/brand-assets]]
└── building it
    ├── the workspace → [[docs/flows/workspace]]
    ├── running it locally → [[docs/flows/local-setup]]
    ├── tests and measurements → [[docs/flows/testing]]
    ├── before a commit and a push → [[docs/flows/commit-checks]]
    └── CI and deploy → [[docs/flows/ci-deploy]]
```

These are Orkide's flows, as treefy keeps them: the ones for code treefy deleted (the blog, the portfolio, the public pages) are gone. A product derived from Orkide keeps them, and adds its own under a node of its own root tree; a flow it changes is changed here too when every product needs it.
