# The database

```tree
Legend: ① must read
① Database: D1 through Drizzle, tables declared once with shared column helpers, relations declared once, migrations generated and applied by Wrangler
├── 1. Tables → camelCase keys map to snake_case columns, ids are UUIDv7 text, times are milliseconds, translated rows carry a locale and a slug ← see [[docs/flows/types-contract]] → packages/db/src/columns.ts
│   ├── Content → posts, projects and their translations, tags and attachments, the site's blocks → packages/db/src/schema/content.ts
│   ├── Taxonomy → categories (a tree) and tags, each with translations → packages/db/src/schema/taxonomy.ts
│   ├── Media → a content-addressed file and its per-language alt text → packages/db/src/schema/media.ts
│   ├── Engagement → contact messages and the daily page-view roll-up → packages/db/src/schema/engagement.ts
│   ├── Auth → Better Auth's tables, generated ← see [[docs/flows/auth]] → packages/db/src/schema/auth.ts
│   └── The barrel → packages/db/src/schema/index.ts
├── 2. Relations → one graph for every table, in Drizzle's relational query format → packages/db/src/relations.ts#relations
├── 3. The client → a Drizzle client over the `DB` binding, importable anywhere because Workers expose bindings at module scope → packages/db/src/client.ts#db
│   └── Ids → every new row takes a time-ordered UUIDv7 → packages/db/src/columns.ts#generateId
├── 4. Queries → each module's repository reads and writes through it
│   ├── One query for a document and its children → the relational API
│   ├── Writes that span tables → `db.batch([...])`, D1's atomic unit
│   └── Multi-column ordering → the callback form, because key order is sort precedence → apps/api/src/modules/post/post.repository.ts#listPublished
├── 5. Changed → edit the schema, then `pnpm --filter @orkide/db db:generate`; the migration is generated, never edited → packages/db/drizzle.config.ts
│   ├── The first → packages/db/migrations/20261001132854_init/migration.sql
│   ├── A snapshot of it → packages/db/migrations/20261001132854_init/snapshot.json
│   ├── Site blocks → packages/db/migrations/20261018113223_site_block/migration.sql
│   ├── And its snapshot → packages/db/migrations/20261018113223_site_block/snapshot.json
│   ├── A post's project → `post.project_id`, nullable, set to null when the project is deleted (ADR-039) → packages/db/migrations/20261201231743_post_project/migration.sql
│   └── And its snapshot → packages/db/migrations/20261201231743_post_project/snapshot.json
├── 6. Applied → locally with `db:migrate:local`, remotely with `db:migrate:remote`; the API's Workers Builds command (set in the dashboard, not in the repo) runs it before every deploy, a manual `deploy` does not ← see [[docs/flows/ci-deploy]] → apps/api/package.json
└── 7. Tested → every API test file gets its own storage, migrated once and emptied before each test ← see [[docs/flows/testing]] → apps/api/vitest.config.ts
```

Whole files, for a change outside the symbols the nodes name:

- `packages/db/src/relations.ts`
- `packages/db/src/client.ts`
- `packages/db/src/columns.ts`
- `apps/api/src/modules/post/post.repository.ts`

## Tables

| Table | Holds |
| --- | --- |
| `post`, `post_translation`, `post_tag`, `post_attachment` | a post, its per-language body, its tags, its attached files |
| `project`, `project_translation`, `project_tag` | the same for projects |
| `site_block` | an edited section of the home page, per language and key |
| `category`, `category_translation`, `tag`, `tag_translation` | terms |
| `media`, `media_translation` | files and their alt text |
| `contact_message` | a stored message, with a hashed address |
| `daily_stat` | views and visitors per day and path |
| `user`, `session`, `account`, `passkey` and Better Auth's others | sign-in |

## Queries

The Drizzle packages are pinned to the v1 release candidate, which is why the generated auth tables are stripped of the old relations helper ([[docs/flows/auth]]).

## Changed

The package's manifest and its TypeScript config are `packages/db/package.json` and `packages/db/tsconfig.json`; `models.ts` derives validators from these tables.
