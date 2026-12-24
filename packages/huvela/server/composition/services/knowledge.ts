import { articleFeedbackKind, articleFeedbackRetention, registerKnowledge } from '../../areas/services';
import { subjectKinds } from '../../kernel/ids';
import { registerItemClock } from '../../kernel/privacy';

export function register(): void {
  registerKnowledge();
  subjectKinds.register(articleFeedbackKind, 'services');
  registerItemClock(articleFeedbackRetention);
}
