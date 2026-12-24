import { defineConfig } from 'drizzle-kit';

/**
 * `pnpm db:generate` only — no `dbCredentials`, because generating migrations
 * is an offline diff against `drizzle/meta/`. Huvela never pushes a schema: the
 * Host applies the committed SQL at boot (`migrationsAsset: 'huvela-db'`), so
 * what runs in development is exactly what runs in production.
 */
export default defineConfig({
  dialect: 'postgresql',
  schema: './server/db/schema/index.ts',
  out: './drizzle',
  schemaFilter: ['huvela'],
  casing: 'snake_case',
});
