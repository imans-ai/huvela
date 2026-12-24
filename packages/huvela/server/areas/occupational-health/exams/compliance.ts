import { and, eq, gte, lte, ne } from 'drizzle-orm';
import { covers } from '../../../kernel/access';
import { belowMinimum } from '../../../kernel/disclosure';
import { HuvelaError } from '../../../kernel/errors';
import { defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { relationshipFacts } from '../../../kernel/people-port';
import { activeOnly } from '../../../kernel/privacy';
import { getEstablishment } from '../../../kernel/structure';
import { LocalDate, TimeZone, today } from '../../../kernel/time';
import { exam } from './schema';
import { HEALTH, tenant, VIEW } from './store';

/** Do not project exam history; only release a whole Establishment/month. */
export const examCompliance = defineQuery('occupational-health.examCompliance', async (ctx, input: { establishmentId: Id; month: LocalDate }) => {
  const { establishmentId, month } = input;
  const end = LocalDate.endOfMonth(month);
  if (month !== LocalDate.startOfMonth(month) || end >= today(ctx.clock, TimeZone.utc)) throw new HuvelaError('invalid_input');
  const { legalEntityId } = await getEstablishment(ctx, { id: establishmentId });
  if (!await covers(ctx, { capability: VIEW, scope: { legalEntityIds: [legalEntityId] }, classes: [HEALTH] })) return { state: 'no_access' } as const;
  const rows = await ctx.tx.select({ relationshipId: exam.relationshipId, personId: exam.personId, dueOn: exam.dueOn, state: exam.state, performedOn: exam.performedOn }).from(exam)
    .where(and(tenant(ctx, exam), eq(exam.legalEntityId, legalEntityId), ne(exam.state, 'cancelled'), gte(exam.dueOn, month), lte(exam.dueOn, end),
      activeOnly(ctx, { activity: 'occupational-health.exams', person: exam.personId, legalEntity: exam.legalEntityId })));
  const cohort = new Map<Id, boolean>();
  for (const on of new Set(rows.map(row => row.dueOn))) {
    const relationships = new Set((await relationshipFacts(ctx, { on, predicates: [{ kind: 'establishment', values: [establishmentId] }] })).map(fact => fact.relationshipId));
    for (const row of rows) {
      if (row.dueOn !== on || !relationships.has(row.relationshipId)) continue;
      const met = row.state === 'exempt' || (row.performedOn !== null && row.performedOn <= on);
      cohort.set(row.personId, (cohort.get(row.personId) ?? true) && met);
    }
  }
  const due = cohort.size;
  if (due === 0) return { state: 'not_applicable' } as const;
  const compliant = [...cohort.values()].filter(Boolean).length;
  // The rate and both counts move together: releasing one must not disclose a small complement.
  if (belowMinimum(compliant, 5) || belowMinimum(due - compliant, 5)) return { state: 'suppressed' } as const;
  return { state: 'value', due, compliant, rate: compliant / due * 100 } as const;
});
