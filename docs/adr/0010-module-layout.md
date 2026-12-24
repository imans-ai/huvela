# 0010 — Module layout: kernel, areas and packs, outside `server/utils`

Status: accepted, 2026-11-14

## Context

About nineteen functional areas and the shared foundations live in one Nuxt layer (ADR 0001), written over time by many hands. Deep modules need boundaries that lint can check. Nitro auto-imports every export under `server/utils/**` (verified in nitropack 2.13.6: `utils/**/*`), which turns helpers into server-wide globals shared with every other mounted app and bypasses import-path lint.

## Decision

```
packages/huvela/
  huvela.app.ts                    Manifest
  server/
    kernel/<module>/              index.ts (the only public surface), domain/ (pure), store.ts, schema.ts
    areas/<area>/                 index.ts (server entry point), ports.ts (what a Country Pack implements),
                                  domain/ (pure), store.ts, schema.ts, privacy.ts, defaults.ts, demo.ts
    packs/<br|generic>/           index.ts (capability map), <area>/ (port implementations),
                                  datasets/, cases/ (golden cases)
    composition/                  the one place that sees everything: wires packs to ports,
                                  area handlers to kernel ports, jobs, the activity source
    demo/                         the shared demo story and its runner
    db/schema/                    columns.ts, index.ts (re-exports every schema.ts)
    api/huvela/ui/<area>/          thin routes
    plugins/
  app/
    areas/<area>/index.ts         client entry point (composables, components, record tabs, home cards)
    pages/huvela/...               thin pages
  i18n/locales/<locale>/<area>.json
  test/                           database-backed and cross-cutting tests, harness
```

- No Huvela code lives under `server/utils/`, `app/composables/` or `app/utils/`; imports are explicit.
- **Dependency direction**, enforced by lint in CI: kernel modules never import areas or packs; an area imports kernel modules and other areas only through their `index.ts`; `domain/` imports nothing with I/O; packs import ports and pure code, never stores; routes and pages import only entry points; `app/` never imports `server/`.
- Where a kernel module needs something from areas (privacy export and erase handlers, subject kinds, the effect of an approval), it declares a port and the area registers a handler in `composition/`. The kernel calls registered handlers; it never imports an area.
- **Cross-area calls**: a direct call to the other area's entry point, inside the caller's transaction, for reads and for invariants that must hold atomically; an event in the transactional outbox for reactions that may fail, retry or fan out. Events never replace authorization or an atomic constraint.
- **Entry points** are named operations `command(ctx, input)` / `query(ctx, input)`. `ctx` carries Organization, actor, access context, clock, transaction and Host seams, built once per request by one route wrapper that validates input with zod and checks the Host Permission. One transaction per command, with its audit event and outbox rows inside. Typed errors map to HTTP in the wrapper.
- **Names**: tables `snake_case`, singular, prefixed by area; files kebab-case; routes `/api/huvela/ui/<area>/<resources>`; jobs `huvela.<area>.<name>`; events `<area>.<entity>.<past-tense>.v<n>`.

- **Parts**: a module has a server entry point and only the other files it uses. The shared lists (`server/composition/index.ts`, `server/db/schema/index.ts`, `server/demo/seeds.ts`, `manifest/index.ts`, `app/client-entries.ts`) name each part that exists, and a test compares the files with the lists.

## Alternatives considered

- **Keep domain code under `server/utils/huvela/`**, as the project's first rule said. Rejected because of auto-import; domain code lives under `server/kernel/*/domain` and `server/areas/*/domain`.
- **Several packages (core, one per area, a Brazil package).** No second consumer, and it contradicts one layer.
- **Folders by technical layer.** Scatters each area over four trees and makes the boundary unlintable.

## Consequences

- One migration stream serves the whole layer; table prefixes keep ownership visible.
- The outbox, the route wrapper and the lint rules must exist before the first area is written.
