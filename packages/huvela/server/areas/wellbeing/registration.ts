import { registerCapability } from '../../kernel/access';
import { registerSubjectAuthorizer } from '../../kernel/documents';
import { subjectKinds } from '../../kernel/ids';
import { columnMergeRepoint, registerMergeRepoint } from '../../kernel/people-port';
import { registerWorkHandler } from '../../kernel/scheduler';
import type { OperationContext } from '../../kernel/http';
import { REPORTS, ROSTER, VIEW, enrolmentKind, programmeKind, reportKind } from './model';
import { disposeRoster, rosterDisposal } from './retention';
import { wellbeingEnrolment } from './schema';

// Carry the participant's current enrolment, refusing to collapse two roster entries.
const mergeRepoint = columnMergeRepoint({ module: 'wellbeing', moves: [wellbeingEnrolment.personId] });

const reportSourceAccess = (ctx: OperationContext) => ctx.can(REPORTS) ? 'allowed' as const : 'denied' as const;

export function registerWellbeing(): void {
  registerMergeRepoint(mergeRepoint);
  for (const kind of [programmeKind, enrolmentKind, reportKind]) subjectKinds.register(kind, 'wellbeing');
  registerCapability(VIEW, { owner: 'wellbeing', self: 'read', manager: 'none', stages: ['worker', 'former'] });
  registerCapability(ROSTER, { owner: 'wellbeing', self: 'none', manager: 'none' });
  registerSubjectAuthorizer(programmeKind, reportSourceAccess);
  registerWorkHandler(rosterDisposal, disposeRoster);
}
