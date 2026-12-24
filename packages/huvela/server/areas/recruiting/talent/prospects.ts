import { and, eq, inArray, lte, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { authorize } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { getDocument } from '../../../kernel/documents';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { type DueWork, defineWorkKind, schedule } from '../../../kernel/scheduler';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate, TimeZone } from '../../../kernel/time';
import { groupErrors } from '../configuration/errors';
import { RECRUITING_MANAGE, recruitingToday } from '../configuration/kinds';
import { type PoolContact, checkSuppression, contactDigests, normalizePoolContact, suppressionInTenant } from './contacts';
import { contactSuppressionKind, prospectKind } from './kinds';
import { periodsOf } from './periods';
import { recruitingContactSuppression, recruitingProspect } from './schema';

const { refuse } = groupErrors('talent');
const prospect = recruitingProspect;
const suppression = recruitingContactSuppression;
type Prospect = typeof prospect.$inferSelect;
export const prospectDeadline = defineWorkKind('recruiting.prospectDeadline', z.object({ id: Id.schema }));
const subjectOf = (row: Prospect) => ({ kind: prospectKind, id: row.id, legalEntityId: row.legalEntityId });

export const prospectInTenant = (ctx: OperationContext) => eq(prospect.organizationId, ctx.organization.id);

async function scheduleDeadline(ctx: CommandContext, row: Prospect) {
  const day = row.silenceDueOn ?? row.noticeDueOn;
  await schedule(ctx, prospectDeadline, { subject: subjectOf(row), key: `prospect:${row.id}:${day}`, due: { date: day, timeZone: TimeZone.utc }, payload: { id: row.id } });
}

async function authorizeContact(ctx: OperationContext, legalEntityId: Id) {
  await authorize(ctx, { capability: RECRUITING_MANAGE, subject: { personId: null, legalEntityId }, classes: ['recruitment', 'personal_identity'] });
}

/** The policy text is pinned to a specific issued version of this Legal Entity's policy Document. */
export async function checkPolicyVersion(ctx: OperationContext, legalEntityId: Id, documentId: Id, versionId: Id) {
  const policy = await getDocument(ctx, { id: documentId });
  if (policy.legalEntityId !== legalEntityId || policy.type !== 'policy' || !policy.versions.some(version => version.id === versionId && version.state === 'issued')) {
    throw refuse('invalid_input', 'invalid_policy_version');
  }
}

export const addProspect = defineCommand('recruiting.addProspect', async (ctx, input: PoolContact & {
  legalEntityId: Id; origin: Prospect['origin']; name?: string | null;
}) => {
  await authorizeContact(ctx, input.legalEntityId);
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const periods = periodsOf(entity, recruitingToday(ctx));
  const contact = normalizePoolContact(input);
  const digests = contactDigests(ctx, contact);
  if (digests.length === 0) throw refuse('invalid_input', 'contact_required');
  await checkSuppression(ctx, digests);
  const name = input.name?.trim() || null;
  if (name !== null && name.length > 160) throw refuse('invalid_input', 'prospect_name_too_long', ['name']);
  const [row] = await ctx.tx.insert(prospect).values({
    organizationId: ctx.organization.id,
    legalEntityId: entity.id,
    origin: input.origin,
    name,
    ...contact,
    contactDigests: digests,
    noticeDueOn: LocalDate.addDays(recruitingToday(ctx), periods.noticeDays),
  }).returning();
  await scheduleDeadline(ctx, row!);
  await recordAuditEvent(ctx, { action: 'recruiting.prospect.added', subject: subjectOf(row!), changes: [{ table: prospect, id: row!.id, fields: [prospect.origin, prospect.noticeDueOn] }] });
  return { id: row!.id, noticeDueOn: row!.noticeDueOn, version: row!.version };
});

export const recordProspectNotice = defineCommand('recruiting.recordProspectNotice', async (ctx, input: { id: Id; documentId: Id; versionId: Id }) => {
  const [row] = await ctx.tx.select().from(prospect).where(and(prospectInTenant(ctx), eq(prospect.id, input.id))).for('update');
  if (!row) throw new HuvelaError('not_found');
  await authorizeContact(ctx, row.legalEntityId);
  ctx.expectVersion(row.version);
  const today = recruitingToday(ctx);
  if (row.noticeSentOn !== null || row.noticeDueOn <= today) throw refuse('domain_rule_violated', 'notice_unavailable');
  await checkSuppression(ctx, row.contactDigests);
  await checkPolicyVersion(ctx, row.legalEntityId, input.documentId, input.versionId);
  const periods = periodsOf(await getLegalEntity(ctx, { id: row.legalEntityId }), today);
  const [updated] = await ctx.tx.update(prospect).set({
    noticeVersionId: input.versionId, noticeSentOn: today, silenceDueOn: LocalDate.addDays(today, periods.silenceDays), version: row.version + 1,
  }).where(and(prospectInTenant(ctx), eq(prospect.id, row.id))).returning();
  await scheduleDeadline(ctx, updated!);
  await recordAuditEvent(ctx, { action: 'recruiting.prospect.notice_recorded', subject: subjectOf(row), changes: [{ table: prospect, id: row.id, fields: [prospect.noticeVersionId, prospect.noticeSentOn, prospect.silenceDueOn] }] });
  return { id: row.id, silenceDueOn: updated!.silenceDueOn, version: updated!.version };
});

export async function eraseProspect(ctx: CommandContext, row: Prospect, action: string): Promise<void> {
  await ctx.tx.delete(prospect).where(and(prospectInTenant(ctx), eq(prospect.id, row.id)));
  await recordAuditEvent(ctx, { action, subject: subjectOf(row), changes: [{ table: prospect, id: row.id, fields: [prospect.noticeDueOn] }] });
}

export async function onProspectDeadline(ctx: CommandContext, work: DueWork<{ id: Id }>): Promise<void> {
  const today = recruitingToday(ctx);
  const [row] = await ctx.tx.select().from(prospect).where(and(
    prospectInTenant(ctx), eq(prospect.id, work.payload.id), lte(sql`coalesce(${prospect.silenceDueOn}, ${prospect.noticeDueOn})`, today),
  )).for('update');
  if (row) await eraseProspect(ctx, row, 'recruiting.prospect.disposed');
}

/** A valid match records the answer by replacing the prospect with an invitation, without retaining its contacts twice. */
export async function acceptProspect(ctx: CommandContext, input: { id: Id; legalEntityId: Id; digests: string[] }) {
  const [row] = await ctx.tx.select().from(prospect).where(and(prospectInTenant(ctx), eq(prospect.id, input.id), eq(prospect.legalEntityId, input.legalEntityId))).for('update');
  if (!row) throw new HuvelaError('not_found');
  if (row.noticeSentOn === null || row.silenceDueOn === null || row.silenceDueOn <= recruitingToday(ctx)
    || !row.contactDigests.some(digest => input.digests.includes(digest))) throw refuse('domain_rule_violated', 'prospect_not_eligible');
  await eraseProspect(ctx, row, 'recruiting.prospect.answered');
}

export const suppressContact = defineCommand('recruiting.suppressContact', async (ctx, input: PoolContact & { legalEntityId: Id; reason: typeof suppression.$inferSelect['reason'] }) => {
  await authorizeContact(ctx, input.legalEntityId);
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const today = recruitingToday(ctx);
  const digests = contactDigests(ctx, normalizePoolContact(input));
  if (digests.length === 0) throw refuse('invalid_input', 'contact_required');
  const reviewOn = LocalDate.addMonths(today, periodsOf(entity, today).suppressionReviewMonths);
  await ctx.tx.insert(suppression).values(digests.map(digest => ({ organizationId: ctx.organization.id, legalEntityId: entity.id, digest, reason: input.reason, reviewOn }))).onConflictDoNothing();
  const rows = await ctx.tx.select({ id: suppression.id }).from(suppression).where(and(suppressionInTenant(ctx), inArray(suppression.digest, digests)));
  for (const row of rows) {
    await recordAuditEvent(ctx, { action: 'recruiting.contact.suppressed', subject: { kind: contactSuppressionKind, id: row.id }, changes: [{ table: suppression, id: row.id, fields: [suppression.reason, suppression.reviewOn] }] });
  }
  const matches = await ctx.tx.select().from(prospect).where(and(prospectInTenant(ctx), eq(prospect.legalEntityId, entity.id), or(...digests.map(digest => sql`${digest} = any(${prospect.contactDigests})`)))).for('update');
  for (const match of matches) await eraseProspect(ctx, match, 'recruiting.prospect.suppressed');
  return { suppressed: true, reviewOn };
});
