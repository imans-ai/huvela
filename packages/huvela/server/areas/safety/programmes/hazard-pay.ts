import { and, eq, gt, isNull, lt, lte, or } from 'drizzle-orm';
import { defineCommand, defineQuery, type OperationContext } from '../../../kernel/http';
import { newId, type Id } from '../../../kernel/ids';
import { getEstablishment, getLegalEntity } from '../../../kernel/structure';
import type { LocalDate } from '../../../kernel/time';
import { defineTimeline } from '../../../kernel/timeline';
import { isExcluded, visibleFacts } from '../exposure/assignments';
import { DOCUMENTS, HAZARD_PAY } from '../exposure/model';
import { exposureRules } from '../exposure/ports';
import { safetyAssignment, safetyAssignmentSlot, safetyExclusion } from '../exposure/schema';
import { groupOf, permission, rule, safetyRecordKind, tenant, versionOf } from '../exposure/store';
import { safetyHazardPay } from './schema';
import { technicalSource } from './technical';

const timeline = defineTimeline({ name: 'safety.hazard_pay_condition', table: safetyHazardPay, subject: safetyRecordKind });

/** Groups with a current unhealthy-work conclusion, for the background adaptation check. */
export async function unhealthyExposureGroups(ctx: OperationContext, input: { relationshipId: Id; date: LocalDate }): Promise<Id[]> {
  if (ctx.actor.kind !== 'machine' || ctx.actor.actsAsUserId) return [];
  const slot = safetyAssignmentSlot;
  const assignment = safetyAssignment;
  const condition = safetyHazardPay;
  const rows = await ctx.tx.selectDistinct({ groupId: slot.groupId }).from(slot)
    .innerJoin(assignment, and(eq(assignment.organizationId, slot.organizationId), eq(assignment.subjectId, slot.id)))
    .innerJoin(condition, and(eq(condition.organizationId, slot.organizationId), eq(condition.groupVersionId, assignment.groupVersionId)))
    .where(and(tenant(ctx, slot), eq(slot.relationshipId, input.relationshipId), isNull(assignment.supersededAt), isNull(condition.supersededAt),
      eq(condition.payKind, 'unhealthy'), eq(condition.state, 'concluded'),
      lte(assignment.validFrom, input.date), or(isNull(assignment.validTo), gt(assignment.validTo, input.date)),
      lte(condition.validFrom, input.date), or(isNull(condition.validTo), gt(condition.validTo, input.date))));
  const result: Id[] = [];
  for (const { groupId } of rows) if (!await isExcluded(ctx, input.relationshipId, groupId, input.date)) result.push(groupId);
  return result;
}

export const saveHazardPayCondition = defineCommand('safety.saveHazardPayCondition', async (ctx, input: {
  conditionId?: Id; groupVersionId: Id; hazardCode: string; kind: 'unhealthy' | 'dangerous'; grade?: 'minimum' | 'medium' | 'maximum';
  state: 'concluded' | 'none'; technicalDocumentId: Id; condition?: string; from: LocalDate; reason?: string;
}) => {
  permission(ctx, DOCUMENTS);
  const version = await versionOf(ctx, input.groupVersionId);
  const group = await groupOf(ctx, version.groupId, true);
  const site = await getEstablishment(ctx, { id: group.establishmentId, on: input.from });
  const entity = await getLegalEntity(ctx, { id: site.legalEntityId });
  if (!exposureRules(entity, input.from).hazardPay) rule('hazard_pay_not_supported');
  if (!version.hazards.some(({ code }) => code === input.hazardCode)) rule('hazard_not_found', 'not_found');
  if ((input.kind === 'unhealthy' && input.state === 'concluded') !== !!input.grade) rule('invalid_hazard_pay_grade', 'invalid_input');
  const source = await technicalSource(ctx, input.technicalDocumentId);
  if (source.type !== 'hazard_pay_report' || source.legalEntityId !== site.legalEntityId || source.effectiveFrom > input.from
    || (source.establishmentIds.length && !source.establishmentIds.includes(site.id))) rule('hazard_pay_source');
  const subjectId = input.conditionId ?? newId();
  const history = await timeline.history(ctx, { subjectId });
  const previous = history.rows.filter(row => row.from <= input.from).at(-1);
  if (input.conditionId && !history.rows.length) rule('hazard_pay_condition', 'not_found');
  if (history.rows.some(({ value }) => value.groupVersionId !== version.id || value.hazardCode !== input.hazardCode || value.payKind !== input.kind)) rule('hazard_pay_identity_fixed');
  if (previous?.value.state === 'concluded' && (input.state === 'none' || previous.value.grade !== input.grade) && !input.reason?.trim()) rule('hazard_pay_change_reason');
  const value = { groupVersionId: version.id, hazardCode: input.hazardCode, payKind: input.kind, grade: input.grade ?? null, state: input.state, technicalDocumentId: source.id, condition: input.condition ?? null };
  const saved = previous?.from === input.from
    ? await timeline.correct(ctx, { subjectId, from: input.from, value, reason: input.reason?.trim() || 'Revised technical conclusion' })
    : await timeline.change(ctx, { subjectId, from: input.from, value, ...(input.reason ? { reason: input.reason } : {}) });
  return { id: subjectId, rowId: saved.id };
});

interface ConditionSegment {
  from: LocalDate; to: LocalDate; kind: 'unhealthy' | 'dangerous' | null; grade: 'minimum' | 'medium' | 'maximum' | null;
  state: 'concluded' | 'none' | 'unknown'; sources: Id[];
}

export const hazardPayConditions = defineQuery('safety.hazardPayConditions', async (ctx, input: { relationshipId: Id; period: { from: LocalDate; to: LocalDate } }): Promise<ConditionSegment[]> => {
  permission(ctx, HAZARD_PAY);
  if (input.period.to <= input.period.from) rule('invalid_period', 'invalid_input');
  const assignments = await visibleFacts(ctx, input, HAZARD_PAY);
  const t = safetyHazardPay;
  const segments: ConditionSegment[] = [];
  for (const assignment of assignments) {
    if (!assignment.groupId || !assignment.groupVersionId || !assignment.from || assignment.to === undefined) continue;
    const x = safetyExclusion;
    const exclusions = await ctx.tx.select({ from: x.from, to: x.to }).from(x).where(and(tenant(ctx, x),
      eq(x.relationshipId, input.relationshipId), eq(x.groupId, assignment.groupId), lt(x.from, input.period.to), or(isNull(x.to), gt(x.to, input.period.from))));
    const rows = await ctx.tx.select().from(t).where(and(tenant(ctx, t), eq(t.groupVersionId, assignment.groupVersionId), isNull(t.supersededAt)));
    for (const row of rows) {
      const from = [input.period.from, assignment.from, row.validFrom].sort().at(-1)!;
      const to = [input.period.to, assignment.to ?? input.period.to, row.validTo ?? input.period.to].sort()[0]!;
      if (from >= to) continue;
      const boundaries = [...new Set([from, to, ...exclusions.flatMap(item => [item.from, item.to]).filter((date): date is LocalDate => date !== null && date > from && date < to)])].sort();
      for (let i = 1; i < boundaries.length; i++) {
        const start = boundaries[i - 1]!;
        const end = boundaries[i]!;
        // An opaque instruction suppresses the group; it does not itself conclude no pay is due.
        if (exclusions.some(item => item.from <= start && (!item.to || item.to > start))) continue;
        segments.push({ from: start, to: end, kind: row.payKind, grade: row.grade, state: row.state, sources: [row.id, row.technicalDocumentId, assignment.id] });
      }
    }
  }
  const points = [...new Set([input.period.from, input.period.to, ...segments.flatMap(({ from, to }) => [from, to])])].sort();
  for (let i = 1; i < points.length; i++) {
    const from = points[i - 1]!;
    const to = points[i]!;
    if (!segments.some(segment => segment.state !== 'unknown' && segment.from <= from && segment.to >= to)) segments.push({ from, to, kind: null, grade: null, state: 'unknown', sources: [] });
  }
  return segments.sort((a, b) => a.from.localeCompare(b.from));
});
