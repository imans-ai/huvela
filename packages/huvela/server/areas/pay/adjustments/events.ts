/**
 * What the group publishes and the stream it reports to.
 *
 * - `pay.collectiveAdjustment.applied.v1`: an adjustment was applied (references only: the
 *   adjustment, its Legal Entity, effect date and Movement Batch, and the relationships it reached),
 *   for payroll's Difference Lines and compensation's worklist of people left below a range minimum.
 * - The Watched Stream `pay.collective_adjustment` (subject: the relationship): applying an
 *   adjustment reports the interval of a relationship that ended after the effect date, which has
 *   no Movement, so every closed period that paid it records a Period Impact. A payroll run's lock
 *   watches it for each relationship of the run.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';
import { defineStream } from '../../../kernel/periods';
import { LocalDate } from '../../../kernel/time';

export const collectiveAdjustmentApplied = defineEventType('pay.collectiveAdjustment.applied.v1', z.object({
  adjustmentId: Id.schema,
  legalEntityId: Id.schema,
  effectDate: LocalDate.schema,
  movementBatchId: Id.schema.nullable(),
  relationshipIds: z.array(Id.schema),
  leaverIds: z.array(Id.schema),
}));

export const collectiveAdjustmentStream = defineStream('pay.collective_adjustment');
