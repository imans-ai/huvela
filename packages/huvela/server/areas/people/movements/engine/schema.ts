/**
 * Tables of operation group `movements/engine` of the `people` area, in the `huvela` schema (ADR
 * 0013), prefixed `people_`. Re-exported by the area's `schema.ts`.
 *
 * - `people_movement_authority`: the Movement Authority of an Authorized Movement (ADR 0175): its
 *   kind and the reference the kind gives the record (unique per kind: an authority is used once),
 *   the revision decided, what it covers and the hash of it, where it stands, until when it may be
 *   used, and who authorised, released, withdrew or let it expire. One per Movement. Deleted with
 *   its Movement when the personnel record is disposed of.
 */
import { index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../../db/schema/columns';
import { peopleMovement, peopleRelationship } from '../../relationships/core/schema';
import { AUTHORITY_STATES } from './domain/authority';

export const peopleMovementAuthority = tenantTable('people_movement_authority', {
  movementId: idColumn('movement_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  /** The registered authority kind (`people.movement_case`, `compensation.decision_package`). */
  kind: text('kind').notNull(),
  /** The kind's reference to the record; `null` only while a Movement's own case is not opened. */
  ref: text('ref'),
  ...classified({
    /** The revision of the record the authority was verified at. */
    revision: text('revision'),
    state: enumColumn('state', AUTHORITY_STATES).notNull(),
    /** What the authority covers, as hashed. */
    covered: jsonb('covered').$type<Readonly<Record<string, unknown>>>().notNull(),
    /** `sha256:<hex>` of the canonical covered payload. */
    payloadHash: text('payload_hash').notNull(),
    /** The last day the authority may be used. */
    expiresOn: localDateColumn('expires_on'),
    authorizedAt: instantColumn('authorized_at'),
    settledAt: instantColumn('settled_at'),
    /** Why it was withdrawn, expired or went stale. */
    reason: text('reason'),
  }, 'employment'),
  ...classified({
    authorizedBy: text('authorized_by'),
    settledBy: text('settled_by'),
  }, 'directory'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.movementId, peopleMovement, { onDelete: 'cascade' }),
  reference(table.relationshipId, peopleRelationship),
  unique('people_movement_authority_movement_unique').on(table.organizationId, table.movementId),
  unique('people_movement_authority_ref_unique').on(table.organizationId, table.kind, table.ref),
  index('people_movement_authority_relationship_idx').on(table.organizationId, table.relationshipId),
]);
