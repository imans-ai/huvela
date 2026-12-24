/**
 * The outbox events and the watched stream of the `journal` group (ADR 0044). Events carry
 * references only.
 *
 * - `timeclock.punch.recorded.v1`: a punch was journalled (its relationship is `null` for an
 *   unattributed import). `worktime` marks the days dirty from it.
 * - The stream `timeclock.punch`: every punch is reported to the `periods` kernel in the punching
 *   transaction, with the relationship as subject and its local date, so that a closed Time Sheet
 *   watching it gets a Period Impact. The recorder knows nothing of who watches.
 */
import { z } from 'zod';
import { defineEventType } from '../../../kernel/outbox';
import { defineStream } from '../../../kernel/periods';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';

export const punchRecorded = defineEventType('timeclock.punch.recorded.v1', z.object({
  journalId: Id.schema,
  recorderId: Id.schema,
  relationshipId: Id.schema.nullable(),
  localDate: LocalDate.schema,
}));

export const punchStream = defineStream('timeclock.punch');
