/**
 * Tables of operation group `requirements/completeness` of the `people` area, in the `huvela`
 * schema (ADR 0013), prefixed `people_`. Re-exported by the area's `schema.ts`.
 *
 * Completeness itself is computed at read time from the documents group's requirement set and never
 * stored. What is stored is the exception HR records against it:
 *
 * - `people_requirement_exemption`: one relationship exempted from one requirement (the finding's
 *   key: `document:<requirement>` or `field:<pack>:<key>`) for one purpose (`confirmation`, or a
 *   purpose another area registered), with the reason, who decided it and the date by which it is
 *   followed up. Lifting keeps the row, with who lifted it and why; one exemption in force per
 *   relationship, requirement and purpose.
 */
import { sql } from 'drizzle-orm';
import { index, integer, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../../db/schema/columns';
import { peopleRelationship } from '../../relationships/core/schema';

const column = (name: string) => sql.identifier(name);

export const peopleRequirementExemption = tenantTable('people_requirement_exemption', {
  relationshipId: idColumn('relationship_id').notNull(),
  /** The key of the finding it removes: `document:<requirement key>` or `field:<pack>:<key>`. */
  requirementKey: text('requirement_key').notNull(),
  /** The completeness purpose it holds for, and no other. */
  purpose: text('purpose').notNull(),
  ...classified({
    /** Why, as HR stated it. */
    reason: text('reason').notNull(),
    /** The day HR is asked to look at it again; it does not end the exemption. */
    followUpBy: localDateColumn('follow_up_by').notNull(),
    liftedAt: instantColumn('lifted_at'),
    liftReason: text('lift_reason'),
  }, 'employment'),
  ...classified({
    /** The Host User who decided it. */
    decidedBy: text('decided_by').notNull(),
    /** The Host User who lifted it. */
    liftedBy: text('lifted_by'),
  }, 'directory'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.relationshipId, peopleRelationship),
  uniqueIndex('people_requirement_exemption_in_force')
    .on(table.organizationId, table.relationshipId, table.requirementKey, table.purpose)
    .where(sql`${column('lifted_at')} is null`),
  index('people_requirement_exemption_relationship_idx').on(table.organizationId, table.relationshipId),
]);
