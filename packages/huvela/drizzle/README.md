# Migrations

Committed SQL, named `NNNN_<name>.sql`. The Host applies every `NNNN_*.sql` here to the `huvela`
schema at boot, in filename order, records it with a checksum in `huvela.__migrations`, and ignores
`meta/`. `0001_initial_schema.sql` is the whole schema of the first release.

**Never edit a migration that has shipped**: the Host refuses one whose text changed. Add a new one.

## Adding a migration

1. Change the module's `schema.ts`.
2. Run `pnpm db:generate --name <what_changed>`. drizzle-kit writes the next numbered file, with the
   new snapshot and journal entry in `meta/`.
3. Add what drizzle-kit cannot know to the end of the generated file: the immutability or Timeline
   helper calls below, and any trigger or function.
4. Commit the SQL file and `meta/` together. Two changes that generate migrations at the same time
   collide on `meta/`: rebase onto the other one, delete your generated files and generate again.

If you wrote the SQL by hand, run `node scripts/db-baseline.mjs` from the repository root afterwards
to rebuild `meta/`.

`test/db/migrations.test.ts` applies every file here to an empty database and fails while the schema
in code and the committed SQL disagree (the drift check). It also checks that the journal and the
snapshot are current.

Every table carries its module's prefix: the folder name with underscores (`time_off_`,
`timeclock_`), with one short form, `ohealth_` for `occupational-health`.

## Immutable tables

Audit, access-log, chain and Evidence rows are never updated or deleted (ADR 0011). A migration
makes its table immutable with

```sql
SELECT "huvela"."make_immutable"('"huvela"."<table>"');
```

which adds triggers that refuse an update, delete or truncate except on the disposal path of the
audit kernel (`underDisposal`). The drift check does not see triggers; prove them in the module's
tests with `expectImmutable(t, table)` from the harness.

## Timeline tables

A Timeline table is built with `timelineTable` from the `timeline` kernel (ADR 0006). Its migration
adds, after the table,

```sql
SELECT "huvela"."make_timeline"('"huvela"."<table>"');
```

which installs the non-overlap re-check (no two believed rows of one subject share a day; no
exclusion constraint, because the standalone Host's database loads no extensions) and refuses any
update but a supersession, and any delete, outside the audit kernel's disposal path. The kernel
refuses to write a Timeline table that lacks it. The migration also adds the references of
`subject_id`, `movement_id` and `import_run_id` it needs; the kernel adds none.

## PostgreSQL

The in-memory database (PGlite) runs every test. CI also applies every migration to a PostgreSQL
server and runs `test/db/postgres.test.ts` there, which covers what PGlite cannot show: concurrent
writers (PGlite runs one transaction at a time).
