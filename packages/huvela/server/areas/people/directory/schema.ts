/**
 * Tables of operation group `directory` of the `people` area, in the `huvela` schema (ADR 0013),
 * prefixed `people_`. Re-exported by the area's `schema.ts`.
 *
 * - `people_visibility_restriction`: a Visibility Restriction, set by HR or the privacy officer for
 *   a safety case. While it is in force on a date the Person is left out of every directory read
 *   (directory, search, typeahead, birthdays, exports) and is a placeholder in the org chart. The
 *   period is `valid_from` to `valid_to` (the last day, inclusive; `null`: no end); lifting it
 *   records `lifted_on`, the first day it no longer applies, and keeps the row as the record of the
 *   decision. The reason is `personal_identity`: it may tell a safety case.
 *
 * This file declares tables only; every read and write of them goes through the allow-listed query
 * file (`directory-at.ts`), as the `huvela/directory-reads` lint requires of the group.
 */
import { sql } from 'drizzle-orm';
import { check, index, integer, text } from 'drizzle-orm/pg-core';
import { classified, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { peoplePerson } from '../identity/persons/schema';

const column = (name: string) => sql.identifier(name);

export const peopleVisibilityRestriction = tenantTable('people_visibility_restriction', {
  personId: idColumn('person_id').notNull(),
  ...classified({
    /** The first day the restriction applies. */
    validFrom: localDateColumn('valid_from').notNull(),
    /** The last day it applies (inclusive); `null`: until lifted. */
    validTo: localDateColumn('valid_to'),
    /** The first day it no longer applies, once lifted. */
    liftedOn: localDateColumn('lifted_on'),
    liftedAt: instantColumn('lifted_at'),
    /** The Host User who set it. */
    setBy: text('set_by').notNull(),
    /** The Host User who lifted it. */
    liftedBy: text('lifted_by'),
  }, 'directory'),
  ...classified({
    /** Why it was set, as the person setting it stated it. */
    reason: text('reason').notNull(),
    /** Why it was lifted. */
    liftReason: text('lift_reason'),
  }, 'personal_identity'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.personId, peoplePerson),
  check('people_visibility_restriction_period_check', sql`${column('valid_to')} is null or ${column('valid_to')} >= ${column('valid_from')}`),
  check('people_visibility_restriction_lift_check', sql`${column('lifted_on')} is null or ${column('lifted_on')} >= ${column('valid_from')}`),
  index('people_visibility_restriction_person_idx').on(table.organizationId, table.personId, table.validFrom),
]);
