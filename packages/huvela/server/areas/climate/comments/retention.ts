import { z } from 'zod';
import type { CommandContext } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { surveyTextsExpireAt } from '../../../kernel/questionnaire';
import { defineWorkKind, schedule } from '../../../kernel/scheduler';
import type { Instant } from '../../../kernel/time';
import { roundKind } from '../rounds/kinds';

export const disposeOriginals = defineWorkKind('climate.disposeCommentOriginals', z.object({ collectionId: Id.schema }));

export async function scheduleCommentDisposal(ctx: CommandContext, input: { id: Id; collectionId: Id; closedAt: Instant }) {
  await schedule(ctx, disposeOriginals, {
    subject: { kind: roundKind, id: input.id }, key: `comments:${input.id}`, due: surveyTextsExpireAt(input.closedAt), payload: { collectionId: input.collectionId },
  });
}
