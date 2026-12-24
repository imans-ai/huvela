import { defineImansOssApp } from '@imans/app-kit';
import { manifest } from './manifest';

/**
 * Huvela's app manifest — what a Host reads to build navigation, register
 * permissions and know which Postgres schema Huvela owns.
 *
 * Navigation, Permissions and suggested Roles are assembled from one fragment
 * per module under `manifest/`; a module declares its own in
 * `manifest/<module>.ts` and never edits this file. Permissions are
 * `huvela.<resource>.<action>`, every nav row carries the one its page declares
 * and every Permission is in the suggested `owner` Role (asserted by
 * `test/manifest.test.ts`).
 */
export const huvelaApp = defineImansOssApp({
  code: 'huvela',
  nameKey: 'huvela.name',
  version: '0.0.1',
  icon: 'i-huvela-mark',
  home: '/huvela',
  dbSchema: 'huvela',
  // `nuxt.config.ts` registers `packages/huvela/drizzle/` under this base name.
  migrationsAsset: 'huvela-db',
  uiLocales: ['en', 'es', 'pt-br'],
  ...manifest,
});

export type HuvelaApp = typeof huvelaApp;
