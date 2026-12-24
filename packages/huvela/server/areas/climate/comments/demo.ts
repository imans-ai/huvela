import { and, eq, isNotNull } from 'drizzle-orm';
import type { DemoStory } from '../../../demo';
import { PERSONA_USER_PREFIX, grantAccess, listProfiles } from '../../../kernel/access';
import { type CommandContext, withActor } from '../../../kernel/http';
import { listeningOwner } from '../surveys/demo';
import { climateSurvey } from '../surveys/schema';
import { climateRound } from '../rounds/schema';
import { COMMENT_REVIEW, COMMENT_REVIEWER_PROFILE, setCommentReviewers } from './policy';
import { commentsToReview, reviewComment, tagComment } from './review';

async function seed(loader: CommandContext, story: DemoStory): Promise<void> {
  const administrator = story.persona('administrator');
  const admin = withActor(loader, { kind: 'user', userId: `${PERSONA_USER_PREFIX}${administrator.key}`, name: administrator.key }, ['huvela.access.manage', 'huvela.access.view']);
  const profile = (await listProfiles(admin, {})).find(item => item.key === COMMENT_REVIEWER_PROFILE);
  if (!profile) return;
  const persona = story.persona('hr_generalist');
  const userId = `${PERSONA_USER_PREFIX}${persona.key}`;
  await grantAccess(admin, { userId, profileId: profile.id, justification: 'A pesquisa inclui todas as empresas do grupo.', reason: 'Revisão dos comentários de clima' });
  const [round] = await loader.tx.select({ id: climateRound.id }).from(climateRound)
    .innerJoin(climateSurvey, and(eq(climateRound.organizationId, climateSurvey.organizationId), eq(climateRound.surveyId, climateSurvey.id)))
    .where(and(eq(climateRound.organizationId, loader.organization.id), eq(climateSurvey.template, 'general_climate'), eq(climateRound.state, 'released')));
  if (!round) throw new TypeError('The demo annual climate Round is missing');
  const owner = listeningOwner(loader, story);
  await setCommentReviewers(owner, { roundId: round.id, personIds: [persona.personId] });
  const suggestionWindows = await loader.tx.select({ id: climateRound.id }).from(climateRound)
    .where(and(eq(climateRound.organizationId, loader.organization.id), isNotNull(climateRound.suggestionMonth)));
  for (const { id } of suggestionWindows) await setCommentReviewers(owner, { roundId: id, personIds: [persona.personId] });
  const reviewer = withActor(loader, { kind: 'user', userId, name: persona.key }, [COMMENT_REVIEW]);
  const queue = await commentsToReview(reviewer, { roundId: round.id });
  if (queue.items.length !== 20) throw new TypeError('The annual climate Round must have twenty comments');
  for (const [index, item] of queue.items.entries()) {
    const input = { roundId: round.id, ref: item.ref };
    const tagged = await tagComment(reviewer, { ...input, themes: [index % 2 ? 'workload' : 'communication'], tags: [index % 2 ? 'Organização do trabalho' : 'Informação'], risk: index === 3 });
    if (index < 3) {
      const rendition = `${item.original!.split(' ').slice(0, 2).join(' ')} […]`;
      await reviewComment(reviewer, { ...input, status: 'redacted', rendition }, { expectedVersion: tagged.version });
    }
    else if (index === 3) await reviewComment(reviewer, { ...input, status: 'withheld', reason: 'identifies_other' }, { expectedVersion: tagged.version });
    else if (index < 16) await reviewComment(reviewer, { ...input, status: 'released' }, { expectedVersion: tagged.version });
  }
}

export const demo = { seed };
