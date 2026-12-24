/**
 * Server entry point of the `people` area: every fact about a human and about an Employment
 * Relationship (ADRs 0014 to 0016): Persons, relationships, Movements, managers, the Directory,
 * documents and completeness.
 *
 * Nothing but one re-export line per operation group (`./<group>/index.ts`), so that work on one
 * group never touches this file. A group with no such part is not listed.
 *
 * Registries other areas fill from their composition files (each returns its unregistration):
 *
 * - `registerHistoryContributor({ id, entries(ctx, { relationshipIds, audience }) })`
 *   (`movements/history`): entries of a relationship's career history, each `{ id, relationshipId,
 *   date, dataClass, floor: 'manager' | 'self' | 'hr', titleKey, params?, migrated? }`. The
 *   contributor applies its own access first; the history filters again by audience floor and by
 *   the classes the viewer reads about the relationship. Used by learning (Certifications obtained)
 *   and career (Opportunity Participations).
 * - `registerTeamSummarySource({ key, permission?, order?, count(ctx, { relationshipIds, date })
 *   })` (`management`): a count and a link on "My team", over the team as of today.
 * - `registerMovementWarningSource({ key, appliesTo, order?, warnings(ctx, proposal) })`
 *   (`movements/engine`): warnings on a proposed Movement of some types; never blocking.
 * - Employment Merge Fields for `documents` templates are registered by `relationships/core`.
 *
 * Client frames for the same contributions are in `app/areas/people/frames` (`registerTeamBlock`,
 * `registerMovementPanel`).
 */
export * from './identity/persons';
export * from './identity/personal-data';
export * from './identity/dependants';
export * from './identity/protected';
export * from './identity/lifecycle';
export * from './relationships/core';
export * from './relationships/placement';
export * from './relationships/chains';
export * from './relationships/external';
export * from './relationships/positions';
export * from './movements/engine';
export * from './movements/history';
export * from './movements/batches';
export * from './movements/reorganizations';
export * from './management';
export * from './directory';
export * from './requirements/documents';
export * from './requirements/completeness';
export * from './import-sheets';
export * from './spine';
