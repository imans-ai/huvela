/**
 * The events the `runs` group of the `payroll` area publishes: references and dates only, never an
 * amount. Events are wake-ups; correctness comes from the revision checks inside the commands. The
 * result, statement and close events belong to the `results` and `statements` groups.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';

const run = {
  runId: Id.schema,
  legalEntityId: Id.schema,
  revision: z.number().int(),
  periodKey: z.string(),
  runKind: z.string(),
};

/** A run revision was approved: its Input Set frozen, its Period Lock taken, its package fixed. */
export const runApproved = defineEventType('payroll.run.approved.v1', z.object({ ...run, lockId: Id.schema }));
/** A Hand-off Package was rendered and can be dispatched. */
export const packageIssued = defineEventType('payroll.package.issued.v1', z.object({ ...run, packageId: Id.schema }));
/** The processor refused a package; `revision` is the refused one, the run opened the next. */
export const runRefused = defineEventType('payroll.run.refused.v1', z.object({ ...run, packageId: Id.schema }));
