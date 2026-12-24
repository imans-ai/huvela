import { and, eq, gt, lte } from 'drizzle-orm';
import { HuvelaError } from '../../../kernel/errors';
import { defineQuery, type OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { exposureOf, safetyProfile, triggerFacts } from '../../safety';
import { periodicDeadline } from './domain/planning';
import type { ExamPurpose } from './ports';
import { intervalOverride, protocol } from './schema';
import { type Exam, history, mayRead, requirePermission, serving, subjectOf, tenant, VIEW } from './store';

export interface ExamNeed {
  relationshipId: Id;
  purpose: ExamPurpose;
  procedures: readonly string[];
  dueOn: LocalDate | null;
  rule: string;
  anchor: string;
  state: 'required' | 'overdue' | 'pending' | 'satisfied' | 'exempt' | 'unknown';
}

type Subject = NonNullable<Awaited<ReturnType<typeof subjectOf>>>;
type Exposure = Awaited<ReturnType<typeof exposureOf>>;

async function readableSafety<T>(load: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await load();
  }
  catch (error) {
    if (error instanceof HuvelaError && ['no_permission', 'no_access', 'not_found'].includes(error.code)) return fallback;
    throw error;
  }
}

function stateOf(dueOn: LocalDate | null, date: LocalDate, row?: Exam): ExamNeed['state'] {
  if (row?.state === 'concluded') return 'satisfied';
  if (row?.state === 'exempt') return 'exempt';
  if (!dueOn) return 'unknown';
  if (dueOn < date) return 'overdue';
  return row && ['scheduled', 'performed'].includes(row.state) ? 'pending' : 'required';
}

export async function needsFor(ctx: OperationContext, subject: Subject, date: LocalDate, rows: readonly Exam[], includeSafety = true): Promise<ExamNeed[]> {
  const { rules, pin } = await serving(ctx, subject.legalEntityId, date);
  const { relationshipId, start, end } = subject;
  const exposure = includeSafety ? await readableSafety<Exposure>(() => exposureOf(ctx, { relationshipId, date }), { state: 'unknown', assignments: [] }) : { state: 'unknown', assignments: [] };
  const groupIds = new Set(exposure.assignments.map(row => row.groupVersionId));
  const settings = includeSafety ? await people(ctx).workSetting(ctx, { relationshipId, on: date }) : null;
  const establishmentId = typeof settings === 'object' && settings ? settings.establishmentId : null;
  const profile = establishmentId ? await readableSafety<Awaited<ReturnType<typeof safetyProfile>> | null>(() => safetyProfile(ctx, { establishmentId, date }), null) : null;
  const exposed = exposure.state === 'known' ? exposure.assignments.some(row => row.hazards.some(hazard => ['physical', 'chemical', 'biological'].includes(hazard.category ?? ''))) : null;
  const protocols = groupIds.size ? await ctx.tx.select().from(protocol).where(and(tenant(ctx, protocol), eq(protocol.legalEntityId, subject.legalEntityId))) : [];
  const matching = protocols.filter(row => row.groupVersionId && groupIds.has(row.groupVersionId));
  const overrides = await ctx.tx.select({ months: intervalOverride.months }).from(intervalOverride)
    .where(and(tenant(ctx, intervalOverride), eq(intervalOverride.relationshipId, relationshipId), lte(intervalOverride.from, date), gt(intervalOverride.until, date)));
  const needs = new Map<string, ExamNeed>();
  const relevant = rows.filter(row => row.state !== 'cancelled');
  const add = (purpose: ExamPurpose, anchor: string, dueOn: LocalDate | null, procedures = matching.filter(row => row.purposes.includes(purpose)).map(row => row.procedure), row = relevant.find(item => item.purpose === purpose && item.anchor === anchor)) => {
    needs.set(`${purpose}:${anchor}`, { relationshipId, purpose, procedures: [...new Set(procedures)].sort(), dueOn, rule: pin, anchor, state: stateOf(dueOn, date, row) });
  };

  if (rules.admissionRequired(subject.kind)) add('admission', 'opening', start);
  if (end && rules.terminationDays) {
    const record = relevant.find(row => row.purpose === 'termination');
    add('termination', record?.anchor ?? end, LocalDate.addDays(end, rules.terminationDays));
  }
  if (start <= date && (!end || date <= end)) {
    const cycles = relevant.filter(row => row.performedOn && row.performedOn <= date && row.state === 'concluded' && (['admission', 'periodic'].includes(row.purpose) || row.periodicCoverage));
    const previous = cycles[0];
    const ceiling = rules.ceiling(exposed, Boolean(profile?.exemption));
    const intervals = [...(ceiling === null ? [] : [ceiling]), ...overrides.map(row => row.months)];
    const periodic = matching.filter(row => row.purposes.includes('periodic'));
    const perProcedure = periodic.map((row) => {
      const last = cycles.flatMap(cycle => cycle.procedures).filter(p => p.code === row.procedure).map(p => p.performedOn).sort().at(-1);
      return periodicDeadline(last ?? start, [row.months, ...intervals]);
    });
    const dueOn = [periodicDeadline(previous?.performedOn ?? start, intervals), ...perProcedure].filter((day): day is LocalDate => day !== null).sort()[0] ?? null;
    const anchor = previous?.id ?? 'opening';
    const opened = relevant.find(row => row.purpose === 'periodic' && row.anchor === anchor);
    add('periodic', anchor, dueOn ?? opened?.dueOn ?? null);
  }
  if (includeSafety && start < date && (!end || date <= end)) {
    const from = LocalDate.addDays(date, -30);
    const changes = await readableSafety(() => triggerFacts(ctx, { relationshipId, window: { from, to: LocalDate.addDays(date, 31) } }), []);
    for (const change of changes) {
      if (change.hazardSetChanged && change.effectiveDate > start) add('risk_change', change.effectiveDate, LocalDate.addDays(change.effectiveDate, -1));
    }
  }
  for (const row of relevant) {
    if (row.purpose === 'periodic' && row.state === 'concluded') continue;
    if (!needs.has(`${row.purpose}:${row.anchor}`)) add(row.purpose, row.anchor, row.dueOn, undefined, row);
  }
  return [...needs.values()].sort((a, b) => (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999') || a.purpose.localeCompare(b.purpose));
}

export const examNeeds = defineQuery('occupational-health.examNeeds', async (ctx, input: { scope: { relationshipIds: readonly Id[] }; asOf: LocalDate }): Promise<ExamNeed[]> => {
  requirePermission(ctx, VIEW);
  const date = LocalDate.parse(input.asOf);
  const result: ExamNeed[] = [];
  for (const id of new Set(input.scope.relationshipIds)) {
    const subject = await subjectOf(ctx, id, date);
    if (subject && await mayRead(ctx, subject, VIEW)) result.push(...await needsFor(ctx, subject, date, await history(ctx, id)));
  }
  return result;
});
