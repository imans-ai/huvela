/**
 * The subject kind of the group's record (ADR 0013), registered from its composition file, and the
 * day "today" means for its rules.
 */
import type { Context } from '../../../../kernel/http';
import { defineSubjectKind } from '../../../../kernel/ids';
import { type LocalDate, TimeZone, today } from '../../../../kernel/time';

export const movementBatchKind = defineSubjectKind('people_movement_batch');

/** The Request Type of a Movement Batch. */
export const BATCH_REQUEST_TYPE = 'people.movement_batch';

/** "Today" for a batch: the UTC date, as access decides authority and the relationship core reads. */
export const batchToday = (ctx: Context): LocalDate => today(ctx.clock, TimeZone.utc);
