import { and, eq } from 'drizzle-orm';
import { snapshotAudience } from '../../kernel/audience';
import { recordAuditEvent } from '../../kernel/audit';
import { defineCommand, defineQuery } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { TOTAL_VIEW, admitRespondent, closeCollection, openCollection, publishQuestionnaire, readRelease } from '../../kernel/questionnaire';
import { MANAGE, ordinary, programmeKind, refuse, requirePermission, wellbeingToday } from './model';
import { findProgramme } from './programmes';
import { wellbeingProgramme as programmes } from './schema';

const question = {
  'en': 'Would you be interested in this programme?',
  'pt-br': 'Você teria interesse neste programa?',
  'es': '¿Te interesaría este programa?',
};

export const openInterestCount = defineCommand('wellbeing.openInterestCount', async (ctx, { programmeId }: { programmeId: Id }) => {
  requirePermission(ctx, MANAGE);
  const row = await findProgramme(ctx, programmeId, true);
  if (row.collectionId !== null) refuse('interest_opened');
  // A confidential service itself never creates an admission. An information programme can ask separately.
  if (row.kind !== 'information' || ordinary(row.category)) refuse('interest_kind');
  const respondents = await snapshotAudience(ctx, { version: row.audienceVersionId, on: wellbeingToday(ctx) });
  const { versionId } = await publishQuestionnaire(ctx, { definition: {
    key: 'wellbeing.interest_count', title: { 'en': row.title, 'pt-br': row.title, 'es': row.title },
    items: [{ id: 'interest', type: 'yes_no', text: question, required: true }],
  } });
  const collection = await openCollection(ctx, { versionId, identityMode: 'anonymous', protocol: 'survey', dataClass: 'employment', minGroupSize: 5 });
  for (const personId of respondents) await admitRespondent(ctx, { collectionId: collection.id, respondent: { personId } });
  await ctx.tx.update(programmes).set({ collectionId: collection.id, version: row.version + 1 })
    .where(and(eq(programmes.organizationId, ctx.organization.id), eq(programmes.id, row.id)));
  await recordAuditEvent(ctx, { action: 'wellbeing.interest.opened', subject: { kind: programmeKind, id: row.id } });
  return { collectionId: collection.id };
});

export const closeInterestCount = defineCommand('wellbeing.closeInterestCount', async (ctx, { programmeId }: { programmeId: Id }) => {
  requirePermission(ctx, MANAGE);
  const row = await findProgramme(ctx, programmeId, true);
  if (!row.collectionId || row.interestClosed) return refuse('interest_not_open');
  await closeCollection(ctx, { collectionId: row.collectionId });
  await ctx.tx.update(programmes).set({ interestClosed: true, version: row.version + 1 })
    .where(and(eq(programmes.organizationId, ctx.organization.id), eq(programmes.id, row.id)));
  await recordAuditEvent(ctx, { action: 'wellbeing.interest.closed', subject: { kind: programmeKind, id: row.id } });
  return { state: 'closed' as const };
});

export const interestCount = defineQuery('wellbeing.interestCount', async (ctx, { programmeId }: { programmeId: Id }) => {
  requirePermission(ctx, MANAGE);
  const row = await findProgramme(ctx, programmeId);
  if (!row.collectionId || !row.interestClosed) return { state: 'pending' as const };
  const result = await readRelease(ctx, { collectionId: row.collectionId, view: TOTAL_VIEW });
  if (result.outcome !== 'released') return { state: 'insufficient' as const };
  const item = result.cells[0]?.items.interest ?? null;
  return { state: 'released' as const, item };
});
