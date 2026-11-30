# The database

```tree
Database: D1 through Drizzle, tables declared once with shared column helpers, relations declared once, migrations generated and applied by Wrangler
├── 1. tables → camelCase keys map to snake_case columns, ids are UUIDv7 text, times are milliseconds, translated rows carry a locale and a slug ← see [[docs/flows/types-contract]] → packages/db/src/columns.ts
│   ├── content → posts, projects and their translations, tags and attachments, the site's blocks → packages/db/src/schema/content.ts
│   ├── taxonomy → categories (a tree) and tags, each with translations → packages/db/src/schema/taxonomy.ts
│   ├── media → a content-addressed file and its per-language alt text → packages/db/src/schema/media.ts
│   ├── engagement → contact messages and the daily page-view roll-up → packages/db/src/schema/engagement.ts
│   ├── auth → Better Auth's tables, generated ← see [[docs/flows/auth]] → packages/db/src/schema/auth.ts
│   └── the barrel → packages/db/src/schema/index.ts
├── 2. relations → one graph for every table, in Drizzle's relational query format → packages/db/src/relations.ts#relations
├── 3. the client → a Drizzle client over the `DB` binding, importable anywhere because Workers expose bindings at module scope → packages/db/src/client.ts#db
│   └── ids → every new row takes a time-ordered UUIDv7 → packages/db/src/columns.ts#generateId
├── 4. queries → each module's repository reads and writes through it
│   ├── one query for a document and its children → the relational API
│   ├── writes that span tables → `db.batch([...])`, D1's atomic unit
│   └── multi-column ordering → the callback form, because key order is sort precedence → apps/api/src/modules/post/post.repository.ts#listPublished
├── 5. changed → edit the schema, then `pnpm --filter @orkide/db db:generate`; the migration is generated, never edited → packages/db/drizzle.config.ts
│   ├── the first → packages/db/migrations/20261001132854_init/migration.sql
│   ├── a snapshot of it → packages/db/migrations/20261001132854_init/snapshot.json
│   ├── site blocks → packages/db/migrations/20261018113223_site_block/migration.sql
│   └── and its snapshot → packages/db/migrations/20261018113223_site_block/snapshot.json
├── 6. applied → locally with `db:migrate:local`, remotely with `db:migrate:remote`; the API build runs it before every deploy ← see [[docs/flows/ci-deploy]] → apps/api/package.json
└── 7. tested → every API test file gets its own storage, migrated once and emptied before each test ← see [[docs/flows/testing]] → apps/api/vitest.config.ts
```

Whole files, for a change outside the symbols the nodes name:

- `packages/db/src/relations.ts`
- `packages/db/src/client.ts`
- `packages/db/src/columns.ts`
- `apps/api/src/modules/post/post.repository.ts`

## tables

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

## queries

The Drizzle packages are pinned to the v1 release candidate, which is why the generated auth tables are stripped of the old relations helper ([[docs/flows/auth]]).

## changed

The package's manifest and its TypeScript config are `packages/db/package.json` and `packages/db/tsconfig.json`; `models.ts` derives validators from these tables.
