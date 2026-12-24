import { disposeSurveyTexts } from '../../../kernel/questionnaire';
import { registerWorkHandler } from '../../../kernel/scheduler';
import { disposeOriginals } from './retention';

export function registerCommentRetention(): () => void {
  return registerWorkHandler(disposeOriginals, (ctx, work) => disposeSurveyTexts(ctx, work.payload));
}
