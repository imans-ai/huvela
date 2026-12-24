import { and, desc, eq, gte, isNull, or } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { packFor, portFor } from '../../../kernel/country';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { type LocalizedText, openCollection, publishQuestionnaire } from '../../../kernel/questionnaire';
import { getLegalEntity } from '../../../kernel/structure';
import { actorId, groupErrors } from '../configuration/errors';
import { RECRUITING_VIEW, recruitingToday } from '../configuration/kinds';
import { settingsOf } from '../configuration/settings';
import { recruitingRequisition } from '../requisitions/schema';
import { openingKind } from './kinds';
import { findOpening, liveCriteria, requireOpeningManager } from './openings';
import type { Confirmations, PostingContent, PublishedRule } from './posting-content';
import { type InternalEligibility, checkInternalEligibility, selectionRulesPort } from './ports';
import { POSTING_AUDIENCES, recruitingOpening, recruitingPosting, recruitingPostingVersion } from './schema';
import { grantWhere } from './visibility';

const { refuse, noPermission, notFound } = groupErrors('openings');
const SELF = 'huvela.self.use';
type Audience = (typeof POSTING_AUDIENCES)[number];
type PostingRow = typeof recruitingPosting.$inferSelect;
type OpeningRow = typeof recruitingOpening.$inferSelect;

const own = (ctx: OperationContext, id: Id) => and(eq(recruitingPosting.organizationId, ctx.organization.id), eq(recruitingPosting.id, id));

async function checklistFor(ctx: OperationContext, opening: OpeningRow, content: PostingContent) {
  const { country } = await getLegalEntity(ctx, { id: opening.legalEntityId });
  const pack = packFor({ country });
  const { publicationChecklist } = portFor({ country }, selectionRulesPort, recruitingToday(ctx));
  const checklists = ['posting', ...(content.items?.length ? ['application_form'] : [])].map(kind => ({
    version: `${kind}:${publicationChecklist.checklistVersion}`, items: publicationChecklist.itemKeys.map(code => ({ code, reference: null })),
  }));
  const checklist: Confirmations = Object.fromEntries(checklists.map(list => [list.version, list.items.map(item => item.code)]));
  return { pack: pack.code, release: pack.release, checklists, checklist };
}

async function checkOpening(ctx: OperationContext, opening: OpeningRow) {
  try {
    await requireOpeningManager(ctx, opening);
  }
  catch (error) {
    if (opening.confidential) throw notFound('opening');
    throw error;
  }
}

async function managedPosting(ctx: CommandContext, id: Id) {
  const [known] = await ctx.tx.select().from(recruitingPosting).where(own(ctx, id));
  if (!known) throw notFound('posting');
  const opening = await findOpening(ctx, known.openingId, { lock: true });
  await checkOpening(ctx, opening);
  const [row] = await ctx.tx.select().from(recruitingPosting).where(own(ctx, id)).for('update');
  if (!row) throw notFound('posting');
  ctx.expectVersion(row.version);
  return { row, opening };
}

async function auditPosting(ctx: CommandContext, opening: OpeningRow, row: PostingRow, action: string, versionId?: Id) {
  await recordAuditEvent(ctx, {
    action: `recruiting.posting.${action}`,
    subject: { kind: openingKind, id: opening.id, legalEntityId: opening.legalEntityId },
    changes: [
      { table: recruitingPosting, id: row.id, fields: [recruitingPosting.audience, recruitingPosting.publishedId] },
      ...(versionId ? [{ table: recruitingPostingVersion, id: versionId, fields: [recruitingPostingVersion.checklist] }] : []),
    ],
  });
}

export const savePostingDraft = defineCommand('recruiting.savePostingDraft', async (ctx, input: { id?: Id; openingId: Id; audience: Audience; content: PostingContent }) => {
  const opening = await findOpening(ctx, input.openingId, { lock: true });
  await checkOpening(ctx, opening);
  if (opening.confidential || !['open', 'paused'].includes(opening.state)) throw refuse('domain_rule_violated', 'posting_unavailable');
  const content = { ...input.content, title: input.content.title.trim(), description: input.content.description.trim(), noticeVersion: input.content.noticeVersion.trim() };
  if (!content.title || content.title.length > 160 || !content.description || content.description.length > 16000 || !content.noticeVersion
    || !/^[a-z]{2}(?:-[a-z]{2})?$/.test(content.locale) || (content.items?.length ?? 0) > 40 || (content.rules?.length ?? 0) > 40
    || !POSTING_AUDIENCES.includes(input.audience)) throw refuse('invalid_input', 'posting_content_invalid');
  const [previous] = await ctx.tx.select().from(recruitingPosting).where(and(
    eq(recruitingPosting.organizationId, ctx.organization.id), eq(recruitingPosting.openingId, opening.id), eq(recruitingPosting.audience, input.audience),
  ));
  if (input.id && input.id !== previous?.id) throw notFound('posting');
  ctx.expectVersion(previous?.version ?? 0);
  const [row] = previous
    ? await ctx.tx.update(recruitingPosting).set({ draft: content, version: previous.version + 1 }).where(own(ctx, previous.id)).returning()
    : await ctx.tx.insert(recruitingPosting).values({ organizationId: ctx.organization.id, openingId: opening.id, audience: input.audience, draft: content }).returning();
  await auditPosting(ctx, opening, row!, 'draft_saved');
  return { id: row!.id, version: row!.version, ...(await checklistFor(ctx, opening, content)) };
});

export const publishPosting = defineCommand('recruiting.publishPosting', async (ctx, input: { id: Id; confirmations: Confirmations }) => {
  const { row, opening } = await managedPosting(ctx, input.id);
  if (opening.state !== 'open' || opening.confidential) throw refuse('domain_rule_violated', 'posting_unavailable');
  const { checklist, ...receipt } = await checklistFor(ctx, opening, row.draft);
  if (Object.entries(checklist).some(([version, codes]) => codes.some(code => !input.confirmations[version]?.includes(code)))) {
    throw refuse('domain_rule_violated', 'posting_checklist_required');
  }
  const { items = [], rules: requested = [], ...copy } = row.draft;
  if (items.some(item => ['person', 'attachment'].includes(item.type))) throw refuse('invalid_input', 'posting_content_invalid');
  const criteria = await liveCriteria(ctx, [opening.id]);
  const rules: PublishedRule[] = requested.map((rule) => {
    const criterion = criteria.find(candidate => candidate.id === rule.criterionId && candidate.kind === 'requirement');
    const item = items.find(candidate => candidate.id === rule.item);
    const options = item?.type === 'yes_no' ? ['yes', 'no'] : item?.type === 'single_choice' ? item.options?.map(option => option.id) : undefined;
    if (!criterion || !item || (item.type !== 'yes_no' && item.type !== 'single_choice') || item.required === false || item.hidden || item.showIf || !options || rule.accepted.length === 0 || rule.accepted.some(answer => !options.includes(answer))) {
      throw refuse('invalid_input', 'posting_rule_invalid');
    }
    return { ...rule, criterion: criterion.name };
  });
  if (new Set(rules.map(rule => rule.criterionId)).size !== rules.length) throw refuse('invalid_input', 'posting_rule_invalid');
  let formVersionId: Id | null = null;
  let collectionId: Id | null = null;
  if (items.length) {
    const form = await publishQuestionnaire(ctx, { definition: {
      key: `recruiting.application_${row.id.replaceAll('-', '_')}_${row.revision + 1}`,
      title: { [copy.locale]: copy.title } satisfies LocalizedText,
      items,
    } });
    formVersionId = form.versionId;
    collectionId = (await openCollection(ctx, { versionId: formVersionId, identityMode: 'identified', dataClass: 'recruitment' })).id;
  }
  const [published] = await ctx.tx.insert(recruitingPostingVersion).values({
    organizationId: ctx.organization.id, postingId: row.id, number: row.revision + 1, content: { ...copy, items }, rules,
    formVersionId, collectionId, checklist: receipt, publishedAt: ctx.clock.now(), publishedBy: actorId(ctx),
  }).returning();
  const [updated] = await ctx.tx.update(recruitingPosting).set({ publishedId: published!.id, revision: published!.number, version: row.version + 1 }).where(own(ctx, row.id)).returning();
  await auditPosting(ctx, opening, updated!, 'published', published!.id);
  return { id: row.id, version: updated!.version, versionId: published!.id };
});

export const unpublishPosting = defineCommand('recruiting.unpublishPosting', async (ctx, input: { id: Id }) => {
  const { row, opening } = await managedPosting(ctx, input.id);
  if (!row.publishedId) throw refuse('domain_rule_violated', 'posting_unavailable');
  const [updated] = await ctx.tx.update(recruitingPosting).set({ publishedId: null, version: row.version + 1 }).where(own(ctx, row.id)).returning();
  await auditPosting(ctx, opening, updated!, 'unpublished');
  return { id: row.id, version: updated!.version };
});

export const postingsForOpening = defineQuery('recruiting.postingsForOpening', async (ctx, input: { openingId: Id }) => {
  const opening = await findOpening(ctx, input.openingId);
  await checkOpening(ctx, opening);
  const rows = await ctx.tx.select().from(recruitingPosting).where(and(eq(recruitingPosting.organizationId, ctx.organization.id), eq(recruitingPosting.openingId, opening.id)));
  return Promise.all(rows.map(async row => ({ ...row, ...await checklistFor(ctx, opening, row.draft) })));
});

const publicCopy = (version: typeof recruitingPostingVersion.$inferSelect) => ({
  ...version.content, versionId: version.id, publishedAt: version.publishedAt,
  items: version.content.items?.filter(item => !item.hidden),
});

async function publications(ctx: OperationContext, audience: Audience, versionId?: Id) {
  const scope = audience === 'public' ? await grantWhere(ctx) : undefined;
  if (scope === null) return [];
  const on = recruitingToday(ctx);
  return ctx.tx.select({ opening: recruitingOpening, version: recruitingPostingVersion }).from(recruitingPosting)
    .innerJoin(recruitingPostingVersion, and(eq(recruitingPosting.organizationId, recruitingPostingVersion.organizationId), eq(recruitingPosting.publishedId, recruitingPostingVersion.id), eq(recruitingPosting.id, recruitingPostingVersion.postingId)))
    .innerJoin(recruitingOpening, and(eq(recruitingPosting.organizationId, recruitingOpening.organizationId), eq(recruitingPosting.openingId, recruitingOpening.id)))
    .innerJoin(recruitingRequisition, and(eq(recruitingRequisition.organizationId, recruitingOpening.organizationId), eq(recruitingRequisition.id, recruitingOpening.requisitionId)))
    .where(and(eq(recruitingPosting.organizationId, ctx.organization.id), eq(recruitingPosting.audience, audience), eq(recruitingOpening.confidential, false),
      eq(recruitingOpening.state, 'open'), eq(recruitingRequisition.state, 'authorised'),
      or(isNull(recruitingRequisition.validUntil), gte(recruitingRequisition.validUntil, on)), scope,
      versionId ? eq(recruitingPostingVersion.id, versionId) : undefined))
    .orderBy(desc(recruitingPostingVersion.publishedAt), desc(recruitingPostingVersion.id));
}

export const careersPreview = defineQuery('recruiting.careersPreview', async (ctx, _input: Record<string, never>) => {
  if (!ctx.can(RECRUITING_VIEW)) throw noPermission(RECRUITING_VIEW);
  return (await publications(ctx, 'public')).map(({ version }) => publicCopy(version));
});

export async function internalPublications(ctx: OperationContext, versionId?: Id) {
  if (!ctx.can(SELF)) throw noPermission(SELF);
  const personId = await linkedPersonOf(ctx);
  if (!personId) return [];
  const relationships = await people(ctx).relationshipsOf(ctx, { personId, on: recruitingToday(ctx) });
  if (relationships.length === 0) return [];
  const settings = await settingsOf(ctx);
  const result = [];
  for (const row of await publications(ctx, 'internal', versionId)) {
    const applicable = relationships.filter(item => settings.internalPostingScope === 'organization' || item.legalEntityId === row.opening.legalEntityId);
    if (applicable.length === 0) continue;
    const eligibility: InternalEligibility = await checkInternalEligibility(ctx, {
      personId, openingId: row.opening.id, postingVersionId: row.version.id, relationshipIds: applicable.map(item => item.relationshipId),
    });
    if (eligibility.status !== 'hidden') result.push({ ...row, personId, eligibility, managerNotice: 'at_offer' as const });
  }
  return result;
}

export const internalPostings = defineQuery('recruiting.internalPostings', async (ctx, _input: Record<string, never>) =>
  (await internalPublications(ctx)).map(({ version, eligibility, managerNotice }) => ({ ...publicCopy(version), eligibility, managerNotice })));

/** Minimal candidate-side scope for the mobility port, without calling eligibility recursively. */
export async function internalPostingScope(ctx: OperationContext, versionId: Id) {
  if (!ctx.can(SELF)) return null;
  const personId = await linkedPersonOf(ctx);
  if (!personId) return null;
  const [row] = await publications(ctx, 'internal', versionId);
  if (!row) return null;
  const settings = await settingsOf(ctx);
  const relationships = await people(ctx).relationshipsOf(ctx, { personId, on: recruitingToday(ctx) });
  return { legalEntityId: row.opening.legalEntityId, relationshipIds: relationships.filter(item =>
    settings.internalPostingScope === 'organization' || item.legalEntityId === row.opening.legalEntityId).map(item => item.relationshipId) };
}
