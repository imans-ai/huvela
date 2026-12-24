import { and, eq, lte } from 'drizzle-orm';
import { z } from 'zod';
import { accessContext } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { defineCommand, defineQuery, type CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { defineNotificationType, emit } from '../../../kernel/notifications';
import { Duration } from '../../../kernel/quantities';
import { defineWorkKind, schedule, type DueWork } from '../../../kernel/scheduler';
import { getEstablishment } from '../../../kernel/structure';
import { Instant } from '../../../kernel/time';
import { permission, rule, tenant } from '../exposure/store';
import { occurrenceEthics } from './ports';
import { occurrenceKind, receipt, reachedOccurrence, reporterOf, subject, updateOccurrence } from './records';
import { safetyOccurrence, safetyReferredText as t } from './schema';

export const referredTextDisposal = defineWorkKind('safety.referredTextDisposal', z.object({}));
const noticeCopy = 'huvela.safety.occurrence_referral';
export const occurrenceReferralNotice = defineNotificationType({
  key: 'safety.occurrence_referral', labelKey: `${noticeCopy}.title`, titleKey: `${noticeCopy}.title`, bodyKey: `${noticeCopy}.body`,
  descriptionKey: `${noticeCopy}.body`, categoryKey: 'huvela.safety.nav.group', channels: ['in_app'], mandatory: true,
  sensitivity: 'normal', params: {}, link: ({ subject }) => `/huvela/me/report?referral=${subject.id}`,
});

export const ethicsAddress = defineQuery('safety.ethicsAddress', async (ctx, input: { establishmentId: Id }) => {
  permission(ctx, 'huvela.self.use');
  const establishment = await getEstablishment(ctx, { id: input.establishmentId });
  return { address: (await occurrenceEthics()?.channel(ctx, { legalEntityId: establishment.legalEntityId }))?.address ?? null };
});

export const referToEthicsChannel = defineCommand('safety.referToEthicsChannel', async (ctx, input: { id: Id }) => {
  const row = await reachedOccurrence(ctx, input.id, true);
  ctx.expectVersion(row.version);
  if (row.state !== 'reported' || row.kind === 'occupational_disease' || !row.account) rule('occurrence_referral_unavailable');
  const disposeAt = Instant.plus(ctx.clock.now(), Duration.hours(90 * 24));
  const [sealed] = await ctx.tx.insert(t).values({ organizationId: ctx.organization.id, occurrenceId: row.id, body: row.account, disposeAt }).returning();
  const updated = await updateOccurrence(ctx, row, { state: 'referred', account: null, place: null, measures: null, sceneDocuments: [], groupVersions: [], managerRelationshipId: null }, 'referred');
  await recordAuditEvent(ctx, { action: 'safety.referral.sealed', subject: subject(row), changes: [{ table: t, id: sealed!.id, fields: [t.disposeAt] }] });
  await schedule(ctx, referredTextDisposal, { subject: subject(row), key: row.id, due: disposeAt, payload: {} });
  const reporter = await reporterOf(ctx, row.id);
  if (reporter) await emit(ctx, { type: occurrenceReferralNotice, recipients: [{ userId: reporter.userId }], subject: subject(row), params: {}, key: `safety:referral:${row.id}` });
  return receipt(updated);
});

export const referralInstructions = defineQuery('safety.referralInstructions', async (ctx, input: { id: Id }) => {
  permission(ctx, 'huvela.self.use');
  const reporter = await reporterOf(ctx, input.id);
  if (!reporter || reporter.userId !== (await accessContext(ctx)).userId) rule('occurrence', 'not_found');
  const [row] = await ctx.tx.select({ legalEntityId: safetyOccurrence.legalEntityId }).from(safetyOccurrence).where(and(tenant(ctx, safetyOccurrence), eq(safetyOccurrence.id, input.id), eq(safetyOccurrence.state, 'referred')));
  if (!row) rule('occurrence', 'not_found');
  const [sealed] = await ctx.tx.select({ disposeAt: t.disposeAt }).from(t).where(and(tenant(ctx, t), eq(t.occurrenceId, input.id)));
  const channel = await occurrenceEthics()?.channel(ctx, { legalEntityId: row.legalEntityId });
  return { address: channel?.address ?? null, canConsent: Boolean(channel?.receiving && sealed && sealed.disposeAt > ctx.clock.now()) };
});

async function dispose(ctx: CommandContext, id: Id, expiredOnly: boolean) {
  const deleted = await ctx.tx.delete(t).where(and(tenant(ctx, t), eq(t.occurrenceId, id), expiredOnly ? lte(t.disposeAt, ctx.clock.now()) : undefined)).returning({ id: t.id });
  if (deleted.length) await recordAuditEvent(ctx, { action: 'safety.referral.text_disposed', subject: { kind: occurrenceKind, id }, changes: deleted.map(row => ({ table: t, id: row.id, fields: [t.disposeAt] })) });
}

export async function disposeReferredText(ctx: CommandContext, work: DueWork) {
  await dispose(ctx, work.subject.id, true);
}

export const consentToEthicsHandover = defineCommand('safety.consentToEthicsHandover', async (ctx, input: { id: Id; consent: true }) => {
  permission(ctx, 'huvela.self.use');
  const access = await accessContext(ctx);
  const reporter = await reporterOf(ctx, input.id);
  if (!reporter || access.userId !== reporter.userId || input.consent !== true) rule('referral_reporter_only', 'no_access');
  const [row] = await ctx.tx.select().from(safetyOccurrence).where(and(tenant(ctx, safetyOccurrence), eq(safetyOccurrence.id, input.id), eq(safetyOccurrence.state, 'referred'))).for('update');
  if (!row) rule('occurrence', 'not_found');
  const [sealed] = await ctx.tx.select().from(t).where(and(tenant(ctx, t), eq(t.occurrenceId, row.id))).for('update');
  const adapter = occurrenceEthics();
  const channel = await adapter?.channel(ctx, { legalEntityId: row.legalEntityId });
  if (!sealed || sealed.disposeAt <= ctx.clock.now() || !adapter || !channel?.receiving) {
    await recordAuditEvent(ctx, { action: 'safety.referral.channel_shown', subject: subject(row) });
    return { status: 'channel_only' as const, address: channel?.address ?? null };
  }
  const { referralId } = await adapter.intake(ctx, { id: row.id, text: sealed.body, reporterPersonId: reporter.personId });
  await dispose(ctx, row.id, false);
  return { status: 'handed_over' as const, referralId };
});
