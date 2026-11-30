# Downloads and clicks, counted

```tree
Downloads: a download link goes through the site, which counts it on its way to the file on the latest GitHub release; a few clicks are counted too, and the owner reads them on the stats page (ADR-038)
├── 1. the links → every release file and both install scripts are links on the site, never GitHub's; the page names the file for each system ← see [[docs/landing]]
│   ├── the files → each build by what, system and processor; Windows on ARM has none yet → packages/validators/src/stats.ts#downloads
│   ├── the lines → the install line for each shell, built from the site's origin → apps/web/src/shared/site.ts#project
│   └── the list → apps/web/src/modules/landing/Download.astro
├── 2. forwarded → the web Worker sends `/dl/<what>/<os>/<arch>`, `/install.sh` and `/install.ps1` to the API as `/api/dl/…` ← see [[docs/flows/web-request]] → apps/web/src/shared/lib/forward.ts#asApi
├── 3. counted and redirected → the API records a `download` event and answers 302 to the file, never cached → apps/api/src/modules/stats/stats.routes.ts#statsRoutes
│   ├── the file → the latest release, so a link never names a version; a build that doesn't exist is a 404 → apps/api/src/modules/stats/stats.service.ts#releaseFile
│   ├── the scripts → counted as `install` and `install-ps1` → apps/api/src/modules/stats/stats.service.ts#installScripts
│   ├── the count → a bot is redirected all the same, only not counted ← see [[docs/flows/analytics]] → apps/api/src/modules/stats/stats.service.ts#countDownload
│   └── the parameters → packages/validators/src/stats.ts#downloadParamsSchema
├── 4. clicks → the beacon sends a named event for two clicks, with where it was: the link to the repository, and the copy of an install line ← see [[docs/site]]
│   ├── the link → `data-event="repo"` and `data-detail` on the anchor, read by one listener → apps/web/src/shared/analytics/beacon.ts#trackClick
│   ├── the copy → apps/web/src/shared/components/CopyLine.astro
│   └── a preview opened → sent by the web Worker as it serves one ← see [[docs/try]]
├── 5. stored → one Analytics Engine point in the columns page views use: the name and the detail where the language and the referrer would be → apps/api/src/modules/stats/analytics.ts#writeEvent
│   └── the names → `download`, `repo`, `copy_command`, `preview_open`; the detail is short and plain → packages/validators/src/stats.ts#eventNames
└── 6. read → the stats page lists each named click and download over a range, and the countries visits come from ← see [[docs/flows/admin]]
    ├── the route → `GET /api/admin/stats/events`, behind the `stats` permission → apps/api/src/modules/stats/stats.service.ts#events
    └── the shape → packages/validators/src/stats.ts#statsEventsSchema
```

Whole files, for a change outside the symbols the nodes name:

- `apps/api/src/modules/stats/stats.routes.ts`
- `apps/api/src/modules/stats/stats.service.ts`
- `apps/api/src/modules/stats/analytics.ts`
- `apps/web/src/shared/lib/forward.ts`
- `apps/web/src/shared/analytics/beacon.ts`
- `packages/validators/src/stats.ts`

## counted and redirected

A retried download counts twice, so GitHub's own counts stay the releases' truth. Nothing is stored in the browser, and nothing in the HTML differs per visitor. A new release file is an entry in `downloads` and a link on the page.

## clicks

The beacon's `event` type accepts `repo`, `copy_command` and `preview_open` from any beacon; `download` is written only by the API.
