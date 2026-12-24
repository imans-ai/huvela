/**
 * Outbox events of the `handoff` group: `worktime.handoff.issued.v1` announces a new revision (with
 * `final` when it carries a termination's final sheet); payroll pulls it with `handoff` and records
 * `acceptHandoff`. References only.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';

export const handoffIssued = defineEventType('worktime.handoff.issued.v1', z.object({
  handoffId: Id.schema,
  legalEntityId: Id.schema,
  periodId: Id.schema,
  competence: z.string(),
  revision: z.number().int(),
  payPeriodRef: z.string().nullable(),
  final: z.boolean(),
}));
