/**
 * The outbox events of the `files` group. Events carry references only.
 *
 * - `timeclock.import.completed.v1`: a source file was journalled; the Recorder's own sequence
 *   numbers it used (`null` when every record was already in the journal).
 * - `timeclock.punch.attributed.v1`: an imported mark that matched no relationship was attributed
 *   to one, with the local date in that relationship's legal zone. `worktime` marks the day dirty
 *   from it, as from `timeclock.punch.recorded.v1`; `previousRelationshipId` is the relationship a
 *   corrected attribution takes the mark from.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';
import { LocalDate } from '../../../kernel/time';

export const importCompleted = defineEventType('timeclock.import.completed.v1', z.object({
  sourceFileId: Id.schema,
  recorderId: Id.schema,
  fromSequence: z.number().int().nullable(),
  toSequence: z.number().int().nullable(),
}));

export const punchAttributed = defineEventType('timeclock.punch.attributed.v1', z.object({
  journalId: Id.schema,
  recorderId: Id.schema,
  relationshipId: Id.schema,
  previousRelationshipId: Id.schema.nullable(),
  localDate: LocalDate.schema,
}));
