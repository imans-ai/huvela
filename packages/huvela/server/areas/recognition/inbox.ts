/**
 * The Inbox source of the `recognition` area: publication questions. A recipient on `ask_me_first`
 * gets one item per Recognition that waits for their answer, acted on in "My recognitions". There
 * is no question while the wall is off.
 */
import type { InboxSource } from '../../kernel/inbox';
import type { OperationContext } from '../../kernel/http';
import { MINE_PAGE, RECOGNITION_USE } from './kinds';
import { mine } from './reads';
import type { RecognitionCard } from './standing';

async function questions(ctx: OperationContext): Promise<readonly RecognitionCard[]> {
  return (await mine(ctx, {})).questions;
}

export const publicationQuestions: InboxSource = {
  key: 'recognition.publication_questions',
  kind: 'work',
  permission: RECOGNITION_USE,
  async pending(ctx) {
    return (await questions(ctx)).map(card => ({
      id: card.id,
      titleKey: 'huvela.recognition.inbox.question',
      party: card.author.name ? { role: 'requester' as const, name: card.author.name } : null,
      since: card.givenAt,
      link: `${MINE_PAGE}?question=${card.id}`,
      version: card.version,
    }));
  },
  async count(ctx) {
    return { total: (await questions(ctx)).length, overdue: 0 };
  },
};
