# Publishing the previews

```tree
Legend: ① must read
Publishing the previews: at each release the sample repos are snapshotted, checked for anything of the machine, uploaded to the media bucket, and the cached preview pages go by the bucket's own notice (ADR-041, ADR-050)
├── 1. The command → one script from the repo's root, naming each sample repo's clone, its snapshot kept beside it, never in git → scripts/preview/publish.sh
│     a clone whose folder isn't a sample's name, as /try/<name> takes it (a-z, 0-9 and -, a letter or digit first), refused before anything is built
│   ├── `--try <repo>` → the repos named go together in one page, `try`, which `/try` serves
│   ├── `--no-upload` → builds and checks only
│   └── `--notes` → each page holds its review sessions' notes too, which are left out unless told, as they are published with it
├── 2. Built → the local app first, then each repo snapshotted into one HTML page that holds the app and the repo's data, PRs read through `gh`, a workspace's repos' too (apps/local/snapshot.ts#gather) ← see [[docs/web]]
│     a NUL in the app's code written as an escape: a page's parser reads one as another character, and the code would no longer be what its policy lets run (apps/local/snapshot.ts)
├── 3. ① Checked → a page that holds a path of the machine, or a token (GitHub's, the mail provider's) or a secret's value, is refused and never uploaded; the one value let through is the made-up secret in treefy's own CI workflow → scripts/preview/publish.sh
├── 4. ① Uploaded → an object named for the repo's folder, under the `previews` prefix of the media bucket, remote through cf (signed in with `cf auth login`), with its content type; the `try` page is the one named `try` → scripts/preview/publish.sh
├── 5. Purged → the upload alone clears the cached pages, within seconds ← see [[docs/flows/jobs]]
│   ├── The bucket → its event notification for `previews/` (created or deleted) goes to the jobs queue
│   ├── The consumer → tells the notice from a job and purges the `previews` tag; it logs `preview snapshot changed` → apps/api/src/queue.ts#queue
│   └── The purge → through the consumer's own context where it has one, else the module's → apps/api/src/modules/preview/preview.service.ts#onUpload
├── 6. The public samples → `github.com/Ouzx/treefy-samples` cloned afresh for `/try`: a workspace of four small projects, whose tours, pre-reviews, made-up notes and merge order its own repo holds → scripts/preview/samples.ts
│   └── How → each PR's branch made here, as a page holds no branch that only origin has, and the clone's `store/` copied into its git folder, where treefy reads it ← see [[docs/web]]
└── 7. A new sample → an upload, with no code; its link on the landing is a code change ← see [[docs/try]], [[docs/landing]]
```

Whole files, for a change outside the symbols the nodes name:

- `apps/api/src/queue.ts`
- `apps/api/src/modules/preview/preview.service.ts`

## The command

The bucket, the notification rule and the queue are treefy's own (`docs/operations.md`); the command is run at each release from a worktree, with the samples' clones made beside the workspace. To take a sample down, delete its object from the bucket; the notice purges it too.
