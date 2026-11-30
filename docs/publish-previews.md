# Publishing the previews

```tree
Publishing the previews: at each release the sample repos are snapshotted, checked for anything of the machine, uploaded to the media bucket, and the cached preview pages go by the bucket's own notice (ADR-041, ADR-050)
├── 1. the command → one script from the repo's root, naming each sample repo's clone, its snapshot kept beside it, never in git → scripts/preview/publish.sh
│   ├── `--try <repo>` → the repos named go together in one page, `try`, which `/try` serves
│   └── `--no-upload` → builds and checks only
├── 2. built → the local app first, then each repo snapshotted into one HTML page that holds the app and the repo's data, PRs read through `gh` ← see [[docs/web]]
├── 3. checked → a page that holds a path of the machine, or a token (GitHub's, the mail provider's) or a secret's value, is refused and never uploaded; the one value let through is the made-up secret in treefy's own CI workflow → scripts/preview/publish.sh
├── 4. uploaded → an object named for the repo's folder, under the `previews` prefix of the media bucket, remote, with its content type; the `try` page is the one named `try` → scripts/preview/publish.sh
├── 5. purged → the upload alone clears the cached pages, within seconds ← see [[docs/flows/jobs]]
│   ├── the bucket → its event notification for `previews/` (created or deleted) goes to the jobs queue
│   ├── the consumer → tells the notice from a job and purges the `previews` tag; it logs `preview snapshot changed` → apps/api/src/queue.ts#queue
│   └── the purge → through the consumer's own context where it has one, else the module's → apps/api/src/modules/preview/preview.service.ts#onUpload
├── 6. the tea-timer sample → the app's tour sample made as a repo of its own, with its agent's tour in its git folder → scripts/preview/tea-timer.ts
│   └── how → `apps/local/sample.ts` builds its repo in a temporary folder and deletes it; the script loads that file with the folder made its own and kept, and fails loudly if the file stops making its repo that way ← see [[docs/web]]
└── 7. a new sample → an upload, with no code; its link on the landing is a code change ← see [[docs/try]], [[docs/landing]]
```

Whole files, for a change outside the symbols the nodes name:

- `apps/api/src/queue.ts`
- `apps/api/src/modules/preview/preview.service.ts`

## the command

The bucket, the notification rule and the queue are treefy's own (`docs/operations.md`); the command is run at each release from a worktree, with the samples' clones made beside the workspace. To take a sample down, delete its object from the bucket; the notice purges it too.
