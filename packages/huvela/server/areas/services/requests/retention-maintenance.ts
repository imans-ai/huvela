import { and, eq, lte, or } from 'drizzle-orm';
import { exemptFromAudit } from '../../../kernel/audit';
import { type Context, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { trackAppointmentRetention } from '../appointments/privacy';
import { servicesAppointment as appointments } from '../appointments/schema';
import { trackArticleFeedback } from '../knowledge/privacy';
import { servicesArticleFeedback as feedback } from '../knowledge/schema';
import { expireDrafts } from './draft-work';
import { trackRequestRetention } from './privacy';
import { servicesRequest as requests, servicesRequestDraft as drafts } from './schema';

const terminal = (ctx: OperationContext) => and(eq(requests.organizationId, ctx.organization.id), eq(requests.retentionTracked, false),
  or(eq(requests.state, 'closed'), eq(requests.state, 'cancelled')));
const untrackedAppointments = (ctx: OperationContext) => and(eq(appointments.organizationId, ctx.organization.id), eq(appointments.retentionTracked, false));
const untrackedFeedback = (ctx: OperationContext) => and(eq(feedback.organizationId, ctx.organization.id), eq(feedback.retentionTracked, false));
const expiredDrafts = (ctx: OperationContext) => and(eq(drafts.organizationId, ctx.organization.id), lte(drafts.expiresAt, ctx.clock.now()));

const hasLegacyRows = defineQuery('services.hasLegacyRetentionRows', async (ctx, _input: undefined) => (
  (await ctx.tx.select({ id: requests.id }).from(requests).where(terminal(ctx)).limit(1)).length > 0
  || (await ctx.tx.select({ id: appointments.id }).from(appointments).where(untrackedAppointments(ctx)).limit(1)).length > 0
  || (await ctx.tx.select({ id: feedback.id }).from(feedback).where(untrackedFeedback(ctx)).limit(1)).length > 0
  || (await ctx.tx.select({ id: drafts.id }).from(drafts).where(expiredDrafts(ctx)).limit(1)).length > 0
));

const catchUp = defineCommand('services.catchUpRetention', async (ctx, _input: undefined) => {
  const limit = 50;
  const terminalRows = await ctx.tx.select().from(requests).where(terminal(ctx)).orderBy(requests.id).limit(limit).for('update', { skipLocked: true });
  const bookedRows = await ctx.tx.select().from(appointments).where(untrackedAppointments(ctx)).orderBy(appointments.id).limit(limit).for('update', { skipLocked: true });
  const feedbackRows = await ctx.tx.select().from(feedback).where(untrackedFeedback(ctx)).orderBy(feedback.id).limit(limit).for('update', { skipLocked: true });
  for (const row of terminalRows) await trackRequestRetention(ctx, row);
  for (const row of bookedRows) await trackAppointmentRetention(ctx, row);
  for (const row of feedbackRows) await trackArticleFeedback(ctx, row);
  const expired = await expireDrafts(ctx);
  if (!terminalRows.length && !bookedRows.length && !feedbackRows.length && !expired) {
    exemptFromAudit(ctx, { reason: 'Services retention catch-up had no remaining work' });
  }
});

/** Quiet hourly catch-up for records created before the Services retention clocks shipped. */
export async function catchUpServicesRetention(ctx: Context): Promise<void> {
  if (await hasLegacyRows(ctx, undefined)) await catchUp(ctx, undefined);
}
