import { and, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { pgTable, uuid } from 'drizzle-orm/pg-core';
import { readWithAccess } from '../../../kernel/access';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { type RelationshipFacts, people, relationshipFacts, relationshipMatches } from '../../../kernel/people-port';
import { activeOnly } from '../../../kernel/privacy';
import { LocalDate } from '../../../kernel/time';
import { getUnit } from '../../org';
import { countsFor, holdingEvidence } from '../certifications/holdings';
import { learningCompliance, policiesOn, statutoryCode, statutoryOn } from '../certifications/policies';
import { learningRetraining } from '../certifications/schema';
import { type ComplianceStatus, evaluateRequirement } from './domain/evaluate';
import { type SourcedRequirement, requirementSources } from './ports';
import { requirementsOn } from './requirements';
import { learningExemption } from './schema';

const shape = pgTable('learning_subject', { id: uuid('id').$type<Id>().notNull(), personId: uuid('person_id'), entity: uuid('entity'), unit: uuid('unit') });

async function visibleFacts(ctx: OperationContext, facts: readonly RelationshipFacts[]) {
  const subjects = facts.map(fact => ({ id: fact.relationshipId, person_id: fact.personId, entity: fact.legalEntityId, unit: Id.schema.safeParse(fact.unitId).data ?? null }));
  const rows = await readWithAccess(ctx, { capability: learningCompliance, subjectKind: 'employment_relationship', tables: learningExemption, fields: { visible: ['development'] }, logAllClasses: true,
    subject: { person: shape.personId, relationship: shape.id, legalEntity: shape.entity, unit: shape.unit },
    query: ({ where, select }) => ctx.tx.select({ ...select, id: sql<Id>`${shape.id}`, accessPersonId: sql`${shape.personId}`, visible: sql<boolean>`true` })
      .from(sql`jsonb_to_recordset(${JSON.stringify(subjects)}::jsonb) as "learning_subject"("id" uuid, "person_id" uuid, "entity" uuid, "unit" uuid)`).where(where),
  });
  const ids = new Set(rows.filter(row => row.visible).map(row => row.id));
  return facts.filter(fact => ids.has(fact.relationshipId));
}

interface Requirement extends SourcedRequirement { source: string; id?: Id; exempt?: boolean }
export interface ComplianceRow {
  relationshipId: Id;
  certificationCode: string;
  title: string;
  status: ComplianceStatus;
  holdingId: Id | null;
  validUntil: LocalDate | null;
  due: LocalDate;
  beforeStart: boolean;
  sources: { key: string; reason: string }[];
}

const unavailable = (error: unknown) => error instanceof HuvelaError && ['unsupported', 'not_found', 'no_access', 'no_permission'].includes(error.code);
export const evidenceInOrder = (status: ComplianceStatus) => status === 'met' || status === 'expiring';

export async function evaluateCompliance(ctx: OperationContext, facts: readonly RelationshipFacts[], date: LocalDate, codes: readonly string[] = [], { excludeRestricted = false } = {}): Promise<ComplianceRow[]> {
  if (!facts.length) return [];
  const [policies, owned, evidence, triggers, exemptions] = await Promise.all([
    policiesOn(ctx, date), requirementsOn(ctx, date), holdingEvidence(ctx, facts.map(fact => fact.personId), date, excludeRestricted),
    ctx.tx.select().from(learningRetraining).where(and(eq(learningRetraining.organizationId, ctx.organization.id), lte(learningRetraining.from, date))),
    ctx.tx.select().from(learningExemption).where(and(eq(learningExemption.organizationId, ctx.organization.id), inArray(learningExemption.relationshipId, facts.map(fact => fact.relationshipId)), lte(learningExemption.from, date), gte(learningExemption.until, date),
      excludeRestricted ? activeOnly(ctx, { activity: 'learning.certification_exemptions', person: learningExemption.personId, legalEntity: learningExemption.legalEntityId }) : undefined)),
  ]);
  const out: ComplianceRow[] = [];
  for (const fact of facts) {
    const needs: Requirement[] = [];
    const missing: string[] = [];
    for (const row of owned) {
      if (!relationshipMatches(row.policy.applicability, fact, date)) continue;
      const { due } = row.policy;
      needs.push({ source: 'learning', id: row.id, certificationCode: row.certificationCode, reason: row.code, beforeStart: due.kind === 'before_start',
        due: due.kind === 'by_date' ? due.date : due.kind === 'within_days' ? LocalDate.addDays(fact.start, due.days) : fact.start,
        exempt: exemptions.some(entry => entry.relationshipId === fact.relationshipId && entry.requirementId === row.id),
      });
    }
    for (const source of requirementSources()) {
      try {
        const rows = await source.requirementsFor(ctx, { relationshipId: fact.relationshipId, date });
        if (rows === null) missing.push(source.key);
        else needs.push(...rows.map(row => ({ ...row, source: source.key })));
      }
      catch (error) {
        if (!unavailable(error)) throw error;
        missing.push(source.key);
      }
    }
    for (const trigger of triggers) {
      const { scope } = trigger;
      if ((scope.kind === 'relationship' && fact.relationshipId === scope.id) || (scope.kind === 'person' && fact.personId === scope.id)
        || (scope.kind === 'establishment' && fact.establishmentId === scope.id) || (scope.kind === 'work_location' && fact.workLocationId === scope.id)
        || (scope.kind === 'unit' && Array.isArray(fact.unitLine) && fact.unitLine.includes(scope.id))) {
        needs.push({ source: 'retraining', certificationCode: trigger.certificationCode, reason: trigger.reason, due: trigger.due, completedOnOrAfter: trigger.from });
      }
    }
    const scoped = evidence.filter(row => row.personId === fact.personId && countsFor(row, fact));
    const requested = codes.length ? codes : [...new Set(needs.map(row => row.certificationCode))];
    const statutory = requested.some(statutoryCode) ? await statutoryOn(ctx, fact.legalEntityId, date) : null;
    for (const code of new Set(requested)) {
      const requirements = needs.filter(row => row.certificationCode === code);
      const effective = requirements.filter(row => !row.exempt);
      const due = effective.map(row => row.due).reduce((a, b) => LocalDate.min(a, b), effective[0]?.due ?? date);
      const completedOnOrAfter = effective.flatMap(row => row.completedOnOrAfter ? [row.completedOnOrAfter] : []).sort().at(-1);
      const policy = policies.get(code)?.policy;
      const standard = statutory?.status === 'found' && Object.hasOwn(statutory.content.certifications, code) ? statutory.content.certifications[code] : undefined;
      const { status, holding } = evaluateRequirement({ date, due, completedOnOrAfter, evidence: scoped.filter(row => row.certificationCode === code),
        available: Boolean(policy || standard) && !missing.length,
        needsReview: Boolean(standard && statutory?.status === 'found' && statutory.content.review !== 'reviewed'),
        exempt: requirements.length > 0 && !effective.length,
        missingPrerequisite: policy?.prerequisites.some(key => !scoped.some(row => row.certificationCode === key && row.state === 'active' && (!row.until || row.until >= date))),
      });
      out.push({ relationshipId: fact.relationshipId, certificationCode: code, title: policy?.title ?? code, status, holdingId: holding?.id ?? null, validUntil: holding?.until ?? null,
        due, beforeStart: effective.some(row => row.beforeStart), sources: requirements.map(row => ({ key: row.source, reason: row.reason })),
      });
    }
    if (!codes.length) for (const key of missing) out.push({ relationshipId: fact.relationshipId, certificationCode: key, title: key, status: 'unknown', holdingId: null, validUntil: null, due: date, beforeStart: true, sources: [{ key, reason: 'unavailable' }] });
  }
  return out;
}

type ComplianceInput = { relationshipIds: readonly Id[]; date: LocalDate };
const factsFor = async (ctx: OperationContext, input: ComplianceInput) => visibleFacts(ctx, await relationshipFacts(ctx, { relationshipIds: input.relationshipIds, on: input.date }));

export const compliance = defineQuery('learning.compliance', async (ctx, input: ComplianceInput) => evaluateCompliance(ctx, await factsFor(ctx, input), input.date));

export const certificationStatus = defineQuery('learning.certificationStatus', async (ctx, input: { relationshipId: Id; certificationCodes: readonly string[]; date: LocalDate }) => {
  const facts = await factsFor(ctx, { ...input, relationshipIds: [input.relationshipId] });
  if (!facts.length) return [...new Set(input.certificationCodes)].map((code): ComplianceRow => ({ relationshipId: input.relationshipId, certificationCode: code, title: code,
    status: 'unknown', holdingId: null, validUntil: null, beforeStart: false, due: input.date, sources: [],
  }));
  return evaluateCompliance(ctx, facts, input.date, input.certificationCodes);
});

export const qualifiedFor = defineQuery('learning.qualifiedFor', async (ctx, input: ComplianceInput & { certificationCodes: readonly string[] }) => {
  const facts = await factsFor(ctx, input);
  const rows = await evaluateCompliance(ctx, facts, input.date, input.certificationCodes);
  return facts.map(({ relationshipId }) => {
    const statuses = rows.filter(row => row.relationshipId === relationshipId);
    return { relationshipId, qualified: input.certificationCodes.length > 0 && statuses.length > 0 && statuses.every(row => evidenceInOrder(row.status)), statuses: statuses.map(({ certificationCode, status }) => ({ certificationCode, status })) };
  });
});

export const complianceMatrix = defineQuery('learning.complianceMatrix', async (ctx, input: { establishmentId?: Id; unitId?: Id; date: LocalDate }) => {
  const facts = await visibleFacts(ctx, await relationshipFacts(ctx, { on: input.date, predicates: [
    ...(input.establishmentId ? [{ kind: 'establishment' as const, values: [input.establishmentId] }] : []),
    ...(input.unitId ? [{ kind: 'unit' as const, values: [input.unitId], descendants: true }] : []),
  ] }));
  const rows = await evaluateCompliance(ctx, facts, input.date);
  const subjects = new Map(facts.map(fact => [fact.relationshipId, fact]));
  const peopleWithRows = facts.filter(fact => rows.some(row => row.relationshipId === fact.relationshipId));
  const names = await people(ctx).displayNames(ctx, { personIds: peopleWithRows.map(fact => fact.personId), purpose: 'everyday' });
  const groupIds = [...new Set(peopleWithRows.flatMap((fact) => {
    const unitId = Id.schema.safeParse(fact.unitId).data;
    return unitId ? [unitId] : [];
  }))];
  const labels = new Map(await Promise.all(groupIds.map(async (id) => {
    try {
      return [id, (await getUnit(ctx, { id, on: input.date })).node?.name ?? null] as const;
    }
    catch (error) {
      if (!unavailable(error)) throw error;
      return [id, null] as const;
    }
  })));
  return { rows: rows.map((row) => {
    const fact = subjects.get(row.relationshipId)!;
    const groupId = Id.schema.safeParse(fact.unitId).data ?? null;
    return { ...row, name: names.get(fact.personId) ?? null, groupId, groupLabel: groupId ? labels.get(groupId) ?? null : null };
  }) };
});

export const trainingStartCheck = {
  key: 'learning.required_training', owner: 'learning',
  check: defineQuery('learning.trainingStartCheck', async (ctx, subject: { relationshipId: Id; start: LocalDate }) => {
    const facts = await relationshipFacts(ctx, { relationshipIds: [subject.relationshipId], on: subject.start });
    const rows = await evaluateCompliance(ctx, facts, subject.start);
    return !facts.length || rows.some(row => row.beforeStart && !evidenceInOrder(row.status) && row.status !== 'exempt')
      ? [{ code: 'required_training', topic: 'other' as const, labelKey: 'huvela.learning.compliance_view.start' }]
      : [];
  }),
};
