/**
 * The approvals module's due work (ADR 0012), scheduled through the scheduler and handled from the
 * composition file. Each handler re-reads the case and does nothing when the work no longer applies.
 *
 * - `approvals.stageDue`: the stage is overdue; its escalation target is added as approvers.
 *   Escalation adds people and never decides.
 * - `approvals.reminder`: pending approvers of the stage are reminded.
 * - `approvals.caseExpiry`: a case still open on its expiry day expires (it is not approved).
 * - `approvals.reresolve`: a management change that was future-dated when it was published takes
 *   effect today; active steps are resolved again (no event fires on the effective date).
 */
import { z } from 'zod';
import { Id } from '../ids';
import { defineWorkKind } from '../scheduler';
import { LocalDate } from '../time';

const stagePayload = z.object({ caseId: Id.schema, round: z.number().int(), stageIndex: z.number().int() });

export const stageDueWork = defineWorkKind('approvals.stageDue', stagePayload);
export const reminderWork = defineWorkKind('approvals.reminder', stagePayload.extend({ day: z.number().int() }));
export const caseExpiryWork = defineWorkKind('approvals.caseExpiry', z.object({ caseId: Id.schema, round: z.number().int() }));
export const reresolveWork = defineWorkKind('approvals.reresolve', z.object({ effectiveDate: LocalDate.schema, reason: z.enum(['management', 'grants']) }));
