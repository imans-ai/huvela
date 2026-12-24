/**
 * Server entry point of the `seeding` kernel module: what production needs from the demo data and
 * reference defaults.
 *
 * The module's only public surface (ADR 0010). The story and its runner live in `server/demo/`,
 * which is never in the production bundle; this module holds what must be there: the demo marker
 * and the defaults ledger, with their tables. What it hides: the marker row, the ledger, version
 * comparison and the per-process memo that makes `ensureDefaults` cheap.
 *
 * - Every port that could transmit externally asks `isDemoOrganization(ctx)` and refuses on true.
 * - A module declares reference defaults in its `defaults.ts` with `defineDefaults([...])`; the
 *   composition root's list is registered at boot (`registerDefaults`), and `ensureDefaults(ctx)`
 *   inserts what an Organization lacks (the server middleware calls it once per Organization).
 * - The structure module registers its "has a Legal Entity" probe with `registerExistingDataProbe`
 *   from its composition file; the demo runner loads the story only where every probe says no.
 * - `demoMarker` and `markDemoOrganization` are for the demo runner and its people-port adapter.
 *
 * This module is outside the seeded module lists: it has no Permission, screen, demo seed, defaults
 * or personal data of its own, so only the schema index lists it.
 */
export { defineDefaults, ensureDefaults, registerDefaults } from './reference-defaults';
export type { AppliedDefault, DefaultItem, ModuleDefaults } from './reference-defaults';
export { demoMarker, existingData, isDemoOrganization, markDemoOrganization, registerExistingDataProbe } from './demo-marker';
export type { DemoMarker, ExistingDataProbe } from './demo-marker';
