# 0001 — Huvela is an Imans OSS App

Status: accepted, 2026-11-14

## Context

Huvela has to work on its own as an open-source product and also mount inside Imans as an installable module. The other Imans OSS Apps already solved this shape: an app layer written against a contract, mounted by a Host that owns identity, tenancy, database, storage and jobs.

## Decision

Huvela follows the same architecture, consuming the shared pieces rather than re-implementing them.

- `packages/huvela` (`@imans/huvela`) is a Nuxt layer. It depends only on `@imans/app-kit` and on the App Shell its Host mounts. It never imports a Host, an auth library or a database driver; ESLint enforces this.
- `apps/standalone` is `extends: ['@imans/host', '@imans/huvela']` and nothing else of substance.
- `@imans/app-kit` and `@imans/host` come from the Host's repository; `@imans/shell`, `@imans/tokens` and `@imans/eslint-plugin-design` come from the App Shell's repository. None is published, so all five are **vendored tarballs** in `vendor/`, pinned by `vendor/host.lock.json` and `vendor/app-shell.lock.json` and checked by `scripts/verify-vendor.mjs`. They are never edited here.
- Huvela declares itself to a Host through the Manifest (`huvela.app.ts`): navigation, Permissions, the Postgres schema `huvela` and the migrations asset `huvela-db`.
- Pages live under `/huvela/*` and the screens' API under `/api/huvela/ui/*`, so the app is namespaced in any Host that mounts several.
- Every table lives in the `huvela` schema and carries `organization_id`. The Organization comes from the Host session, never from a request body. Migrations are committed SQL, applied by the Host at boot.
- Dependency versions follow the catalog of the Host's repository, because that is what the vendored Host was built and typechecked against.

## Consequences

- A fix to the Host, the App Kit or the App Shell is made upstream and arrives by re-vendoring. A bump can change what lint accepts and is reviewed as a behaviour change.
- The vendored Host ships TypeScript source under `node_modules`, which needs two build workarounds (`nitro.esbuild.options.exclude` in the standalone, the `nitro:config` hook in the layer) and one typecheck exclusion. They are commented where they live and go away when the packages are published as built artifacts.
- The standalone Host still carries another app's defaults in places (its PGlite directory default, its development password). Huvela overrides what it can in `apps/standalone/nuxt.config.ts`; the rest is an upstream generalization.

## Alternatives considered

- **Copy `packages/host` and `packages/app-kit` into this repo.** Three diverging Hosts within a year. Rejected.
- **A plain Imans module (Django plus Imans app pages).** No standalone product, no open-source app. Rejected, as the other Imans OSS Apps did.
