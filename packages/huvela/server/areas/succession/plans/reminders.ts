import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { linkedUsersOf, structuralGrantHolders } from '../../../kernel/access';
import type { CommandContext } from '../../../kernel/http';
import { type Id, defineSubjectKind, deterministicId } from '../../../kernel/ids';
import { defineNotificationType, emit } from '../../../kernel/notifications';
import { people } from '../../../kernel/people-port';
import { defineWorkKind, schedule } from '../../../kernel/scheduler';
import { type LocalDate, TimeZone, today } from '../../../kernel/time';
import { covering, postAt, readCode, scope } from '../access';
import { successionExitRisk } from '../judgements/schema';
import { day, id } from '../model';
import { successionNomination } from '../nominations/schema';
import { planKind, riskKind } from '../retention';
import { successionPlan } from './schema';

const page = '/huvela/succession';
const titleKey = 'huvela.succession.reminder';
export const successionReminderKind = defineSubjectKind('succession_reminder');
export const successionReminder = defineNotificationType({ key: 'succession.review_due', labelKey: titleKey, titleKey,
  channels: ['in_app'], mandatory: false, sensitivity: 'sensitive', capability: readCode, link: () => page,
});
export const successionReminderWork = defineWorkKind('succession.reviewDue', z.object({ kind: z.enum(['plan', 'exit_risk']), id, date: day }));

export async function scheduleSuccessionReminder(ctx: CommandContext, kind: 'plan' | 'exit_risk', id: Id, date: LocalDate) {
  await schedule(ctx, successionReminderWork, { subject: { kind: kind === 'plan' ? planKind : riskKind, id },
    key: `${kind}:${id}:${date}`, due: { date, timeZone: TimeZone.utc }, payload: { kind, id, date } });
}

export async function sendSuccessionReminder(ctx: CommandContext, payload: z.output<typeof successionReminderWork.payload>) {
  const on = today(ctx.clock, TimeZone.utc);
  if (on < payload.date) return;
  const talent = 'huvela.talent.read';
  const holders = await structuralGrantHolders(ctx, [readCode, talent], { standingClass: 'talent' });
  let recipients: { userId: string }[] = [];
  if (payload.kind === 'plan') {
    const [row] = await ctx.tx.select().from(successionPlan).where(and(scope(ctx, successionPlan), eq(successionPlan.id, payload.id), eq(successionPlan.state, 'active')));
    if (!row || row.reviewBy !== payload.date) return;
    const post = await postAt(ctx, row.post, on);
    const nominees = await ctx.tx.select({ personId: successionNomination.personId }).from(successionNomination)
      .where(and(scope(ctx, successionNomination), eq(successionNomination.planId, row.id)));
    const excluded = new Set((await linkedUsersOf(ctx, [...post.incumbents, ...nominees].map(person => person.personId))).values());
    for (const [userId, scopes] of holders) {
      if (excluded.has(userId)) continue;
      const eligible = (scopes.get(readCode) ?? []).filter(grant => scopes.get(talent)?.some(item => item.grantId === grant.grantId));
      if ((await covering(ctx, { today: on, personId: null, eligible }, [post], post.incumbents)).length) recipients.push({ userId });
    }
  }
  else {
    const r = successionExitRisk;
    const [row] = await ctx.tx.select().from(r).where(and(scope(ctx, r), eq(r.id, payload.id), isNull(r.supersededOn)));
    if (!row || row.reviewBy !== payload.date) return;
    const subject = await people(ctx).employment(ctx, { relationshipId: row.relationshipId });
    const scopes = holders.get(row.author);
    const eligible = (scopes?.get(readCode) ?? []).filter(grant => scopes?.get(talent)?.some(item => item.grantId === grant.grantId));
    if (subject && (await linkedUsersOf(ctx, [subject.personId])).get(subject.personId) !== row.author
      && (await covering(ctx, { today: on, personId: null, eligible }, [], [subject])).length) recipients = [{ userId: row.author }];
  }
  if (recipients.length) await emit(ctx, { type: successionReminder, recipients,
    subject: { kind: successionReminderKind, id: deterministicId('succession:reminder', ctx.organization.id) }, key: `${payload.kind}:${payload.id}:${payload.date}` });
}
