import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, defineCommand, type OperationContext } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { defineEventType, publish } from '../../../kernel/outbox';
import { LocalDate } from '../../../kernel/time';
import { type FitnessAnswer, occupationalReturnFacts } from '../../time-off';
import { ensureExam } from '../exams/commands';
import { change, findExam, history, readingDay, refuse, tenant, writeAccess } from '../exams/store';
import { effectiveDeterminations } from '../fitness/operations';
import { MANAGE_ADAPTATION, adaptationAudit, anchors, insertPlan, restrictionRows, returnKind } from './operations';
import { adaptationPlan, expectedReturn, workRestriction } from './schema';

export const occupationalReturnExpected = defineEventType('occupational-health.return.expected.v1', z.object({
  relationshipId: Id.schema, absenceId: Id.schema, effectiveDate: LocalDate.schema,
}));

async function syncReturn(ctx: CommandContext, input: { absenceId: Id; relationshipId: Id }, coordinated: boolean) {
  const facts = await occupationalReturnFacts(ctx, input);
  if (!facts) refuse('absence', 'not_found');
  const { date, active, required } = facts;
  const { relationshipId, absenceId } = input;
  if (coordinated) await writeAccess(ctx, MANAGE_ADAPTATION, await anchors(ctx, relationshipId, date ?? readingDay(ctx)));
  const where = and(tenant(ctx, expectedReturn), eq(expectedReturn.absenceId, absenceId));
  const [known] = await ctx.tx.select().from(expectedReturn).where(where).for('update');
  if (!date || !active || (!required && !coordinated && !known)) {
    if (known) {
      const pending = (await history(ctx, relationshipId)).find(row => row.purpose === 'return' && row.anchor === absenceId);
      if (pending && pending.state === 'required' && !pending.referralId) await change(ctx, pending, { state: 'cancelled' }, 'exam.cancelled');
    }
    if (coordinated) refuse('return_date_required', 'invalid_input');
    return null;
  }
  const subject = await anchors(ctx, relationshipId, date);
  const [created] = await ctx.tx.insert(expectedReturn).values({ ...subject, organizationId: ctx.organization.id, absenceId, dueOn: date, examRequired: required }).onConflictDoNothing().returning();
  if (created) {
    await publish(ctx, occupationalReturnExpected, { subject: { kind: returnKind, id: created.id }, legalEntityId: subject.legalEntityId, data: { absenceId, relationshipId, effectiveDate: date } });
    await adaptationAudit(ctx, returnKind, 'return.expected', created);
  }
  else {
    await ctx.tx.update(expectedReturn).set({ dueOn: date, examRequired: required }).where(where);
    await adaptationAudit(ctx, returnKind, 'return.synchronised', known ?? (await ctx.tx.select().from(expectedReturn).where(where))[0]!);
  }
  if (required) {
    const row = await ensureExam(ctx, subject, { purpose: 'return', anchor: absenceId, dueOn: date });
    if (row.state === 'required' && row.dueOn !== date) await change(ctx, row, { dueOn: date }, 'exam.rescheduled');
  }
  else {
    const row = (await history(ctx, subject.relationshipId)).find(exam => exam.purpose === 'return' && exam.anchor === absenceId);
    if (row?.state === 'required' && !row.referralId) await change(ctx, row, { state: 'cancelled' }, 'exam.cancelled');
  }
  return { absenceId, date, examRequired: required };
}

export const expectReturn = defineCommand('occupational-health.expectReturn', async (ctx, input: { absenceId: Id; relationshipId: Id }) => {
  return syncReturn(ctx, input, true);
});

export async function onAbsenceChange(ctx: CommandContext, input: { absenceId: Id; relationshipId: Id }): Promise<void> {
  try {
    await syncReturn(ctx, input, false);
  }
  catch (error) {
    if (!(error instanceof HuvelaError) || error.code !== 'not_found') throw error;
  }
}

/** Narrow answer for Time off, which has already authorised its absence. */
export async function fitnessForReturn(ctx: OperationContext, input: { relationshipId: Id; absenceId: Id }): Promise<FitnessAnswer> {
  const [occasion] = await ctx.tx.select().from(expectedReturn).where(and(tenant(ctx, expectedReturn), eq(expectedReturn.relationshipId, input.relationshipId), eq(expectedReturn.absenceId, input.absenceId)));
  const row = (await history(ctx, input.relationshipId)).find(exam => exam.purpose === 'return' && exam.anchor === input.absenceId && exam.state !== 'cancelled');
  const date = occasion?.dueOn ?? row?.dueOn;
  if (!date) return 'unknown';
  const [determination] = row ? await effectiveDeterminations(ctx, [row.id]) : [];
  const effective = determination && (!determination.validUntil || determination.validUntil >= date) ? determination : null;
  if (effective?.conclusion === 'unfit') return 'unfit';
  if (!effective && (row?.state === 'scheduled' || row?.state === 'performed')) return 'pending';
  if (!effective && (occasion?.examRequired || row)) return 'unknown';
  const restrictions = await restrictionRows(ctx, input.relationshipId, date);
  const restricted = !!restrictions.length || effective?.restrictions.some(value => value.from <= date && (!value.until || value.until > date));
  if (!restricted) return effective ? 'fit' : 'unknown';
  const [plan] = await ctx.tx.select({ id: adaptationPlan.id }).from(adaptationPlan).where(and(
    tenant(ctx, adaptationPlan), eq(adaptationPlan.relationshipId, input.relationshipId), eq(adaptationPlan.absenceId, input.absenceId),
    eq(adaptationPlan.compatibleWork, true), inArray(adaptationPlan.state, ['agreed', 'monitoring']), sql`${adaptationPlan.from} <= ${date}`,
  )).limit(1);
  return plan ? 'restricted' : 'pending';
}

type ReturnActionInput = { relationshipId: Id; referenceDate?: LocalDate | null };

function examAction(purpose: 'return' | 'risk_change') {
  return {
    key: `occupational-health.${purpose}_exam`, owner: 'occupational-health', statutory: true, params: {},
    async start(ctx: CommandContext, input: ReturnActionInput) {
      const date = input.referenceDate ?? readingDay(ctx);
      const subject = await anchors(ctx, input.relationshipId, date);
      if (purpose === 'return') {
        const [occasion, extra] = await ctx.tx.select().from(expectedReturn).where(and(tenant(ctx, expectedReturn), eq(expectedReturn.relationshipId, input.relationshipId), eq(expectedReturn.dueOn, date))).limit(2);
        if (!occasion || extra || !occasion.examRequired) return 'not_applicable';
        return (await ensureExam(ctx, subject, { purpose, anchor: occasion.absenceId, dueOn: date })).id;
      }
      return (await ensureExam(ctx, subject, { purpose, anchor: date, dueOn: date })).id;
    },
    async status(ctx: OperationContext, ref: string): Promise<'done' | 'cancelled' | 'open'> {
      if (ref === 'not_applicable') return 'done';
      const row = await findExam(ctx, Id.parse(ref));
      return !row || row.purpose !== purpose || row.state === 'cancelled' ? 'cancelled' : ['concluded', 'exempt'].includes(row.state) ? 'done' : 'open';
    },
    async reverse(ctx: CommandContext, ref: string): Promise<'nothing_to_reverse' | 'needs_human'> {
      if (ref === 'not_applicable') return 'nothing_to_reverse';
      const row = await findExam(ctx, Id.parse(ref));
      return !row || row.state === 'cancelled' ? 'nothing_to_reverse' : 'needs_human';
    },
  };
}

const planAction = {
  key: 'occupational-health.adaptation_plan', owner: 'occupational-health', statutory: false, params: {},
  async start(ctx: CommandContext, input: ReturnActionInput) {
    const date = input.referenceDate ?? readingDay(ctx);
    const [occasion] = await ctx.tx.select().from(expectedReturn).where(and(tenant(ctx, expectedReturn), eq(expectedReturn.relationshipId, input.relationshipId), eq(expectedReturn.dueOn, date))).limit(1);
    const restrictions = await restrictionRows(ctx, input.relationshipId, date);
    if (!restrictions.length) return 'not_applicable';
    const subject = await anchors(ctx, input.relationshipId, date);
    const plan = await insertPlan(ctx, subject, { relationshipId: input.relationshipId, from: date, origin: 'return', absenceId: occasion?.absenceId, restrictionIds: restrictions.map(row => row.id) });
    return plan.id;
  },
  async status(ctx: OperationContext, ref: string): Promise<'done' | 'cancelled' | 'open'> {
    if (ref === 'not_applicable') return 'done';
    const [row] = await ctx.tx.select().from(adaptationPlan).where(and(tenant(ctx, adaptationPlan), eq(adaptationPlan.id, Id.parse(ref))));
    return !row || row.closingReason === 'cancelled' ? 'cancelled' : row.state === 'open' ? 'open' : 'done';
  },
  async reverse(_ctx: CommandContext, ref: string): Promise<'nothing_to_reverse' | 'needs_human'> {
    return ref === 'not_applicable' ? 'nothing_to_reverse' : 'needs_human';
  },
};

export const adaptationJourneyActions = [examAction('return'), examAction('risk_change'), planAction];

export const unfitAtTermination = {
  key: 'occupational-health.unfit_at_termination', owner: 'occupational-health',
  async assess(ctx: OperationContext, input: { relationshipId: Id; from: LocalDate; until: LocalDate }) {
    const rows = (await history(ctx, input.relationshipId)).filter(exam => exam.purpose === 'termination' && exam.state === 'concluded' && exam.dueOn >= input.from && exam.dueOn <= input.until);
    const [latest] = await effectiveDeterminations(ctx, rows.map(row => row.id));
    return latest?.conclusion === 'unfit' ? [{ source: 'occupational-health.unfit_at_termination', code: 'unfit_at_termination', outcome: 'review' as const }] : [];
  },
};

export const rosterConstraints = {
  id: 'occupational-health.restrictions',
  async constraints(ctx: OperationContext, input: { relationshipIds: readonly Id[]; from: LocalDate; to: LocalDate }) {
    if (!input.relationshipIds.length) return [];
    const rows = await ctx.tx.select({ relationshipId: workRestriction.relationshipId, type: workRestriction.type, from: workRestriction.from, to: workRestriction.until, value: workRestriction.value })
      .from(workRestriction).where(and(tenant(ctx, workRestriction), inArray(workRestriction.relationshipId, [...input.relationshipIds]), inArray(workRestriction.type, ['no_night_work', 'reduced_hours']),
        sql`${workRestriction.from} <= ${input.to}`, sql`(${workRestriction.until} is null or ${workRestriction.until} > ${input.from})`));
    return rows.map(({ relationshipId, type, from, to, value }) => ({ relationshipId, from, to, limit: type === 'no_night_work' ? 'night_work' as const : 'long_shift' as const, maxDailySeconds: type === 'reduced_hours' ? Number(value) : null }));
  },
};
