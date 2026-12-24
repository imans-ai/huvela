// Root ESLint config. The important part is the boundary rule on
// packages/huvela: the app layer may depend on @imans/app-kit, on the App Shell
// its Host mounts and on the platform libraries of ADR 1000, and on nothing
// host-specific (docs/adr/0001). The deny list below covers the whole layer;
// client code (`app/**`) is further held to the allowlist of ADR 1000 by
// `huvela/boundaries`.
import imansDesign from '@imans/eslint-plugin-design';
import { createConfigForNuxt } from '@nuxt/eslint-config/flat';
import huvelaLayout from './scripts/eslint/huvela-layout.mjs';

const HOST_SPECIFIC_IMPORTS = [
  { name: '@imans/host', message: 'The Huvela layer must not import the Host. Use the App Kit seams.' },
  { name: 'better-auth', message: 'Auth belongs to the Host. Use useImansSession()/getHostContext().' },
];

/**
 * Which database is open is a Host decision. Huvela receives a Drizzle instance
 * through the App Kit database seam and must never be able to tell PGlite from
 * node-postgres.
 */
const DRIVER_IMPORTS = ['@electric-sql/pglite', 'pg', 'postgres', 'drizzle-orm/pglite', 'drizzle-orm/node-postgres']
  .map(name => ({ name, message: 'Driver selection belongs to the Host. Use getAppDatabase(event).' }));

const HOST_SPECIFIC_PATTERNS = ['@imans/host/*', 'better-auth/*', 'firebase*', 'firebase-admin*', '@google-cloud/*', '@aws-sdk/*'];

export default createConfigForNuxt({
  features: {
    stylistic: { semi: true, quotes: 'single', indent: 2 },
  },
})
  .append({
    ignores: ['**/.nuxt/**', '**/.output/**', '**/dist/**', '**/node_modules/**', '**/coverage/**', 'vendor/**', '.agents/**', '.claude/**'],
  })
  .append({
    // Nuxt file-based routing names pages/layouts by path; the rule is noise there.
    files: ['**/pages/**/*.vue', '**/layouts/**/*.vue', '**/app.vue', '**/error.vue'],
    rules: { 'vue/multi-word-component-names': 'off' },
  })
  .append({
    files: ['packages/huvela/**/*.{ts,vue,mts}'],
    rules: {
      'no-restricted-imports': ['error', { paths: [...HOST_SPECIFIC_IMPORTS, ...DRIVER_IMPORTS], patterns: HOST_SPECIFIC_PATTERNS }],
    },
  })
  .append({
    /**
     * The code layout of ADR 0010: dependency direction between kernel
     * modules, areas, Country Packs, the composition root, routes and pages,
     * `org` never importing `people`, no file under an auto-imported folder,
     * and directory, search and chart code of `people` reading only through
     * the allow-listed directory query, and the packages client code may
     * import (ADR 1000: an allowlist, with the libraries of visual primitives
     * only under `app/kernel/visual`). The rules live in
     * `scripts/eslint/huvela-layout.mjs`; `packages/huvela/test/lint/` proves
     * each one fires on a violating fixture.
     */
    files: ['packages/huvela/**/*.{ts,vue,mts,js,mjs}'],
    plugins: { huvela: huvelaLayout },
    rules: {
      'huvela/boundaries': 'error',
      'huvela/no-auto-imported-folder': 'error',
      'huvela/directory-reads': 'error',
    },
  })
  .append({
    // Pure domain code never reads the system clock or performs I/O through a
    // global: time arrives as an argument or from the injected clock (ADR 0013).
    files: ['packages/huvela/server/**/domain/**/*.ts'],
    rules: {
      'no-restricted-globals': ['error',
        { name: 'Date', message: 'Domain code never uses the system Date: take a LocalDate/Instant argument (ADR 0013).' },
        { name: 'performance', message: 'Domain code never reads the clock: take time as an argument (ADR 0013).' },
        { name: 'fetch', message: 'Domain code performs no I/O.' },
        { name: 'process', message: 'Domain code performs no I/O and reads no environment.' },
        { name: 'setTimeout', message: 'Domain code never schedules work.' },
        { name: 'setInterval', message: 'Domain code never schedules work.' },
      ],
    },
  })
  .append({
    // A test harness booting its own in-memory PGlite is a test opening a
    // database, not the layer choosing a driver.
    files: ['packages/huvela/test/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { paths: HOST_SPECIFIC_IMPORTS, patterns: HOST_SPECIFIC_PATTERNS }],
    },
  })
  .append({
    /**
     * DESIGN.md as lint rules (`@imans/eslint-plugin-design`, vendored from the
     * same commit as the vendored App Shell, so the rules and the components
     * always agree).
     *
     * The two rules upstream ships as warnings — `page-uses-shell` and
     * `spacing-grid` — are errors here: Huvela starts on `ImansPage`, so there
     * is no migration to baseline.
     *
     * `files` narrows the preset to the UI surface: server code has no markup
     * and its vocabulary collides with Tailwind's.
     */
    ...imansDesign.configs.recommended,
    files: ['**/*.vue', '**/app/**/*.{ts,mts}', '**/app.config.ts'],
    rules: {
      ...imansDesign.configs.recommended.rules,
      'imans-design/page-uses-shell': 'error',
      'imans-design/spacing-grid': 'error',
    },
  });
