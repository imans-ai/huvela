/**
 * The events the group publishes when a plan's decision is recorded: references and dates, never a
 * personal value. The plan's Movements publish their own `people.movement.applied.v1` and its batch
 * `people.batch.applied.v1`; the management change goes out as `people.management.changed.v1` (the
 * approvals module re-resolves open steps from it, with its own due work for the future date).
 */
import { z } from 'zod';
import { Id } from '../../../../kernel/ids';
import { defineEventType } from '../../../../kernel/outbox';
import { LocalDate } from '../../../../kernel/time';

/** A Reorganization was applied: its structure, people and heads are written for its date. */
export const reorganizationApplied = defineEventType('people.reorganization.applied.v1', z.object({
  reorganizationId: Id.schema,
  effectiveDate: LocalDate.schema,
  unitIds: z.array(Id.schema),
  createdUnitIds: z.array(Id.schema),
  closedUnitIds: z.array(Id.schema),
  batchId: Id.schema.nullable(),
}));

/** An applied Reorganization was cancelled before its date: what it wrote for that date is cancelled. */
export const reorganizationCancelled = defineEventType('people.reorganization.cancelled.v1', z.object({
  reorganizationId: Id.schema,
  effectiveDate: LocalDate.schema,
  unitIds: z.array(Id.schema),
}));
