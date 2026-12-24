/**
 * What the evaluation group registers at boot, from its composition file (ADR 0074): the subject
 * kinds of its records (the evaluation round is the About Subject of the scorecards' admissions),
 * its notification types, and its answers to the candidacies group's ports: a current Decision to
 * advance opens the `offer` stage (guard 2), and a submitted scorecard shows an interviewer the
 * team's notes.
 */
import { subjectKinds } from '../../../kernel/ids';
import { registerNotificationType } from '../../../kernel/notifications';
import { registerWorkHandler } from '../../../kernel/scheduler';
import { registerAdvanceDecisions, registerOwnScorecards } from '../candidacies/ports';
import { advancedByDecision } from './decisions';
import { remindInterviewers } from './interviews';
import { NOTIFICATION_TYPES, decisionKind, evaluationRoundKind, interviewKind, interviewKitKind, interviewReminder, scorecardKind } from './kinds';
import { submittedByViewer } from './reads';

export function registerEvaluation(): void {
  for (const kind of [interviewKitKind, interviewKind, evaluationRoundKind, scorecardKind, decisionKind]) subjectKinds.register(kind, 'recruiting');
  for (const type of NOTIFICATION_TYPES) registerNotificationType(type);
  registerWorkHandler(interviewReminder, (ctx, work) => remindInterviewers(ctx, work.payload));
  registerAdvanceDecisions({ advanced: advancedByDecision });
  registerOwnScorecards({ submitted: submittedByViewer });
}
