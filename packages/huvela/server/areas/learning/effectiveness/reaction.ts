import { and, eq } from 'drizzle-orm';
import { linkedPersonOf, linkedUsersOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { TOTAL_VIEW, admitRespondent, closeCollection, openCollection, publishQuestionnaire, readRelease } from '../../../kernel/questionnaire';
import { absent, itemKind, refuse, trainingRecordKind } from '../catalogue/access';
import { findVersion } from '../catalogue/items';
import { learningInstructor, learningItemVersion as learningVersion, learningSession, learningSessionMember } from '../catalogue/schema';
import { org } from '../delivery/assignments';
import { effectivenessRecord } from './followup';
import { learningReaction as r } from './schema';

const scope = (ctx: OperationContext, id: Id) => and(org(ctx, r), eq(r.itemVersionId, id));

export async function teachesVersion(ctx: OperationContext, version: Awaited<ReturnType<typeof findVersion>>) {
  const personId = await linkedPersonOf(ctx);
  if (!personId) return false;
  const instructor = learningInstructor;
  const owner = version.definition.programmeOwnerId;
  if (owner) {
    const [found] = await ctx.tx.select({ id: instructor.id }).from(instructor).where(and(org(ctx, instructor), eq(instructor.id, owner), eq(instructor.personId, personId)));
    if (found) return true;
  }
  const m = learningSessionMember;
  const s = learningSession;
  const [member] = await ctx.tx.select({ id: m.id }).from(m).innerJoin(s, and(org(ctx, s), eq(s.id, m.sessionId)))
    .where(and(org(ctx, m), eq(m.role, 'instructor'), eq(m.personId, personId), eq(s.itemVersionId, version.id))).limit(1);
  return !!member;
}

export const inviteReaction = defineCommand('learning.inviteReaction', async (ctx, input: { trainingRecordId: Id }) => {
  if (ctx.actor.kind !== 'machine') refuse('learning_effectiveness_work', 'no_access');
  const record = await effectivenessRecord(ctx, input.trainingRecordId);
  if (record) {
    const [version] = await ctx.tx.select({ id: learningVersion.id }).from(learningVersion)
      .where(and(org(ctx, learningVersion), eq(learningVersion.id, record.itemVersionId))).for('update');
    if (version) {
      const [existing] = await ctx.tx.select().from(r).where(scope(ctx, version.id)).for('update');
      if (!existing?.closed) {
        let collectionId = existing?.collectionId;
        if (!collectionId) {
          const { versionId } = await publishQuestionnaire(ctx, { definition: { key: `learning.reaction_${version.id.replaceAll('-', '')}`,
            title: { 'en': 'Training reaction', 'pt-br': 'Avaliação do treinamento', 'es': 'Valoración de la formación' }, items: [{
              id: 'useful', type: 'scale', text: { 'en': 'How useful was the training?', 'pt-br': 'Qual foi a utilidade do treinamento?', 'es': '¿Qué tan útil fue la formación?' },
              scale: { min: 1, max: 5 }, required: true,
            }] } });
          collectionId = (await openCollection(ctx, { versionId, identityMode: 'anonymous', protocol: 'survey', dataClass: 'development' })).id;
          await ctx.tx.insert(r).values({ organizationId: ctx.organization.id, itemVersionId: version.id, collectionId });
        }
        const users = await linkedUsersOf(ctx, [record.personId]);
        await admitRespondent(ctx, { collectionId, respondent: { personId: record.personId, userId: users.get(record.personId) } });
      }
    }
  }
  await recordAuditEvent(ctx, { action: 'learning.reaction.checked', subject: { kind: trainingRecordKind, id: input.trainingRecordId } });
});

export const closeReaction = defineCommand('learning.closeReaction', async (ctx, { itemVersionId }: { itemVersionId: Id }) => {
  const version = await findVersion(ctx, itemVersionId);
  if (!await teachesVersion(ctx, version)) refuse('learning_reaction_owner', 'no_access');
  const [row] = await ctx.tx.select().from(r).where(scope(ctx, itemVersionId)).for('update');
  if (!row) return absent('learning_reaction');
  if (row.closed) refuse('learning_reaction_closed');
  await closeCollection(ctx, { collectionId: row.collectionId });
  await ctx.tx.update(r).set({ closed: true }).where(scope(ctx, itemVersionId));
  await recordAuditEvent(ctx, { action: 'learning.reaction.closed', subject: { kind: itemKind, id: version.itemId } });
});

export async function reactionFor(ctx: OperationContext, version: Awaited<ReturnType<typeof findVersion>>) {
  if (!await teachesVersion(ctx, version)) return { state: 'hidden' as const };
  const [row] = await ctx.tx.select().from(r).where(scope(ctx, version.id));
  if (!row) return { state: 'not_opened' as const };
  if (!row.closed) return { state: 'collecting' as const };
  const release = await readRelease(ctx, { collectionId: row.collectionId, view: TOTAL_VIEW });
  if (release.insufficient) return { state: 'suppressed' as const };
  const useful = release.cells[0]?.items.useful;
  return { state: 'released' as const, mean: useful?.decision === 'shown' ? useful.mean : null };
}
