/**
 * The events the `leaves` group publishes: references only, never a type, a reason, a diagnosis or
 * an amount. Payroll and the obligations area treat them as wake-ups and pull the facts; the
 * `formalities` group reacts to re-list the steps of the absence.
 *
 * The log's names with underscores (`time_off.benefit_case.updated.v1`) are written in the
 * outbox's form: `time-off.benefitCase.updated.v1`.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';

const leaveData = z.object({
  absenceId: Id.schema,
  relationshipId: Id.schema,
  legalEntityId: Id.schema,
});

export const benefitCaseUpdated = defineEventType('time-off.benefitCase.updated.v1', leaveData.extend({ benefitCaseId: Id.schema }));
export const returnCaseOpened = defineEventType('time-off.returnCase.opened.v1', leaveData.extend({ returnCaseId: Id.schema }));
export const protectionFactChanged = defineEventType('time-off.protectionFact.changed.v1', z.object({
  protectionFactId: Id.schema,
  relationshipId: Id.schema,
  legalEntityId: Id.schema,
}));
