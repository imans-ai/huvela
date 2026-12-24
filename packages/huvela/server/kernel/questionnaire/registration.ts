/**
 * The engine's due work, registered from its composition file: the disposal of drafts left idle for
 * 30 days, and of the sealed buffer of a survey still open 24 months after it opened; and how its
 * Person ids move when two Persons are merged.
 */
import { registerMergeRepoint } from '../people-port';
import { registerWorkHandler } from '../scheduler';
import { disposeDraft, disposeIdleDraft } from './drafts';
import { questionnaireMergeRepoint } from './merge';
import { disposeOpenSurvey, disposeStaleSurvey } from './release';

export function registerQuestionnaireWork(): void {
  registerWorkHandler(disposeDraft, disposeIdleDraft);
  registerWorkHandler(disposeOpenSurvey, disposeStaleSurvey);
  registerMergeRepoint(questionnaireMergeRepoint);
}
