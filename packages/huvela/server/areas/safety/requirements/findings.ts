import { and, desc, eq, lte } from 'drizzle-orm';
import { portFor } from '../../../kernel/country';
import { acceptanceStatus } from '../../../kernel/documents';
import { defineQuery, type OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people, relationshipFacts, relationshipMatches, type RelationshipFacts } from '../../../kernel/people-port';
import { getEstablishment, getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { activeAssignments, permission, tenant } from '../exposure/store';
import { issueFacts } from '../equipment/issues';
import { safetyInstructionReceipt, safetyPpeSizeProfile } from '../equipment/schema';
import { equipmentIssue, safetyView, scopedFacts } from './access';
import { combine, kinds, matches, matrix, type Kind, type Rule, type State } from './domain/evaluation';
import { requirementEvidence, requirementsPack } from './ports';
import { safetyInstruction, safetyRequirementOutside, safetyRequirementRule } from './schema';

const latest = <T extends { code: string }>(rows: T[]) => [...new Map(rows.reverse().map(r => [r.code, r])).values()];

async function needs(ctx: OperationContext, fact: RelationshipFacts) {
  const date = fact.on;
  const assignments = await activeAssignments(ctx, date, { relationshipId: fact.relationshipId });
  const facts = {
    hazards: assignments.flatMap(({ group }) => group.hazards.flatMap(h => [h.code, `${h.category ?? ''}:${h.code}`])),
    activities: assignments.flatMap(({ group, fact: assignment }) => (assignment.activities ?? group.activities).split(/[,;\s]+/)),
  };
  const r = safetyRequirementRule;
  const configured = latest(await ctx.tx.select().from(r).where(and(tenant(ctx, r), lte(r.from, date))).orderBy(desc(r.version)));
  const entity = await getLegalEntity(ctx, { id: fact.legalEntityId });
  const pack = portFor(entity, requirementsPack, date);
  const outside = safetyRequirementOutside;
  const held = await ctx.tx.select().from(outside).where(and(tenant(ctx, outside), eq(outside.legalEntityId, entity.id), lte(outside.from, date))).orderBy(desc(outside.from));
  const selected = configured.filter(rule => matches(rule, facts) && (!rule.predicates.length || relationshipMatches(rule.predicates, fact, date)));
  const from = assignments.reduce((on, a) => a.fact.validFrom < on ? a.fact.validFrom : on, assignments[0]?.fact.validFrom ?? fact.start);
  const official: Rule[] = pack.rules.filter(rule => matches(rule, facts)).map(rule => ({ ...rule, from, source: 'pack' }));
  const controls: Rule[] = assignments.flatMap(({ group, fact: assignment }) => group.hazards.flatMap(h => (h.equipmentTypes ?? []).map(target => ({ code: `${group.id}:${target}`, kind: 'equipment', target, from: assignment.validFrom, dueDays: 0, intervalDays: null, blocks: [], source: 'technical_document' }))));
  const instr = safetyInstruction;
  const instructions = latest(await ctx.tx.select().from(instr).where(and(tenant(ctx, instr), lte(instr.from, date))).orderBy(desc(instr.version)));
  const assigned = instructions.filter(i => i.groupVersionId ? assignments.some(({ group }) => group.id === i.groupVersionId) : i.activity && facts.activities.includes(i.activity));
  const instructionRules: Rule[] = assigned.map(i => ({ code: i.code, kind: 'instruction', target: i.code, source: 'organization', from: i.from, dueDays: 0, intervalDays: null, blocks: [] }));
  return { rules: combine([...official, ...selected.map(r => ({ ...r, from: r.from < fact.start ? fact.start : r.from })), ...controls, ...instructionRules]), instructions, held };
}

export interface RequirementFinding {
  key: string; relationshipId: Id; kind: Kind; target: string; dueOn: LocalDate; state: State;
  source: Rule['source']; dataClass: 'health_occupational' | 'employment'; blocks: string[]; evidence?: Id; heldOutsideReason?: string;
}
export type ProjectedFinding = RequirementFinding | { key: string; relationshipId: Id; kind: 'restricted'; state: State };

async function findings(ctx: OperationContext, fact: RelationshipFacts, included: readonly Kind[]): Promise<RequirementFinding[]> {
  const relationshipId = fact.relationshipId;
  const date = fact.on;
  const adapter = requirementEvidence();
  const policy = included.some(kind => kind !== 'exam') ? await needs(ctx, fact) : null;
  const requests = policy?.rules.filter(rule => included.includes(rule.kind)) ?? [];
  const certificationCodes = requests.filter(r => r.kind === 'training').map(r => r.target);
  const certifications = certificationCodes.length ? await adapter.certificationStatus(ctx, { relationshipId, certificationCodes, date }) : new Map<string, State>();
  const equipment = requests.some(r => r.kind === 'equipment') ? await issueFacts(ctx, relationshipId, date) : [];
  const out: RequirementFinding[] = [];
  for (const required of requests) {
    const { kind, target, dueOn, source, blocks } = required;
    let state: State = date > dueOn ? 'overdue' : 'required';
    let evidence: Id | undefined;
    const outside = source === 'pack' ? policy?.held.find(h => required.codes.includes(h.code)) : undefined;
    if (kind === 'training') {
      state = certifications.get(target) ?? 'unknown';
      if (state === 'unsupported' || state === 'exempt') state = 'unknown';
    }
    else if (kind === 'equipment') {
      const current = equipment.find(({ row, returned }) => row.type === target && !returned);
      if (current) {
        const { row, disputed } = current;
        const intervals = [row.snapshot.usefulLifeDays, required.intervalDays].filter((days): days is number => days !== null && days !== undefined);
        const expired = (row.snapshot.productExpiry && date > row.snapshot.productExpiry) || (row.snapshot.nextInspectionOn && date > row.snapshot.nextInspectionOn) || intervals.some(days => date >= LocalDate.addDays(row.issuedOn, days));
        if (disputed) state = 'pending';
        else if (!expired && row.certificateCheck === 'valid') state = 'satisfied';
        else if (!expired) state = 'unknown';
        evidence = row.id;
      }
    }
    else if (kind === 'instruction') {
      const instruction = policy?.instructions.find(i => i.code === target);
      if (instruction) {
        const t = safetyInstructionReceipt;
        const [receipt] = await ctx.tx.select().from(t).where(and(tenant(ctx, t), eq(t.instructionId, instruction.id), eq(t.relationshipId, relationshipId)));
        if (receipt) {
          const status = await acceptanceStatus(ctx, { requestId: receipt.requestId });
          if (status.acceptanceId && status.acceptedAt && status.acceptedAt.slice(0, 10) <= date) {
            state = 'satisfied';
            evidence = status.acceptanceId;
          }
          else if (state !== 'overdue') state = 'pending';
        }
      }
    }
    out.push({ key: `${kind}:${target}`, relationshipId, kind, target, dueOn, state, source, blocks, dataClass: 'employment', evidence, heldOutsideReason: outside?.reason });
  }
  if (included.includes('exam')) {
    for (const exam of await adapter.examFindings(ctx, { relationshipId, date })) out.push({ ...exam, relationshipId, kind: 'exam', source: 'pack', blocks: [], dataClass: 'health_occupational' });
  }
  return out;
}

async function projected(ctx: OperationContext, scope: Awaited<ReturnType<typeof scopedFacts>>, kinds: readonly Kind[]): Promise<ProjectedFinding[]> {
  const groups = await Promise.all(scope.map(async ({ fact, employment, occupational }) => (await findings(ctx, fact, kinds)).map((row, index) => {
    if (row.dataClass === 'employment' ? employment : occupational) return row;
    return { key: `restricted:${index}`, relationshipId: row.relationshipId, kind: 'restricted' as const, state: row.state };
  })));
  return groups.flat();
}

export const requirements = defineQuery('safety.requirements', async (ctx, input: { relationshipIds: readonly Id[]; date: LocalDate; kinds?: readonly Kind[] }) => {
  permission(ctx, safetyView);
  const facts = await relationshipFacts(ctx, { relationshipIds: input.relationshipIds, on: input.date });
  return projected(ctx, await scopedFacts(ctx, safetyView, facts), input.kinds ?? kinds);
});

async function siteFacts(ctx: OperationContext, establishmentId: Id, date: LocalDate) {
  await getEstablishment(ctx, { id: establishmentId, on: date });
  return relationshipFacts(ctx, { predicates: [{ kind: 'establishment', values: [establishmentId] }], on: date });
}

export const requirementMatrix = defineQuery('safety.requirementMatrix', async (ctx, input: { establishmentId: Id; date: LocalDate; kinds?: readonly Kind[] }) => {
  permission(ctx, safetyView);
  const facts = await siteFacts(ctx, input.establishmentId, input.date);
  const scope = await scopedFacts(ctx, safetyView, facts);
  const byId = new Map(scope.filter(s => s.directory).map(({ fact }) => [String(fact.relationshipId), fact.personId]));
  const names = await people(ctx).displayNames(ctx, { personIds: [...byId.values()], purpose: 'everyday' });
  return matrix(await projected(ctx, scope, input.kinds ?? kinds)).map((row) => {
    const personId = byId.get(row.relationshipId);
    return { ...row, label: personId ? names.get(personId) ?? null : null };
  });
});

async function pickList(ctx: OperationContext, facts: readonly RelationshipFacts[]) {
  const scope = await scopedFacts(ctx, equipmentIssue, facts);
  const names = await people(ctx).displayNames(ctx, { personIds: scope.filter(({ directory, employment }) => directory && employment).map(({ fact }) => fact.personId), purpose: 'everyday' });
  return (await Promise.all(scope.filter(({ employment }) => employment).map(async ({ fact, directory }) => {
    const t = safetyPpeSizeProfile;
    const [profile] = await ctx.tx.select().from(t).where(and(tenant(ctx, t), eq(t.relationshipId, fact.relationshipId)));
    return (await findings(ctx, fact, ['equipment'])).filter(row => row.state !== 'satisfied' && row.state !== 'pending').map(row => ({ relationshipId: row.relationshipId, label: directory ? names.get(fact.personId) ?? null : null, type: row.target, state: row.state, dueOn: row.dueOn, size: profile?.sizes[row.target] ?? null, replacement: Boolean(row.evidence) }));
  }))).flat();
}

export const ppeToIssue = defineQuery('safety.ppeToIssue', async (ctx, input: { establishmentId: Id; asOf: LocalDate }) => {
  permission(ctx, equipmentIssue);
  return pickList(ctx, await siteFacts(ctx, input.establishmentId, input.asOf));
});

export const ppeDueFor = defineQuery('safety.ppeDueFor', async (ctx, input: { relationshipId: Id; asOf: LocalDate }) => {
  permission(ctx, equipmentIssue);
  const facts = await relationshipFacts(ctx, { relationshipIds: [input.relationshipId], on: input.asOf });
  if (ctx.actor.kind !== 'machine') return pickList(ctx, facts);
  return (await Promise.all(facts.map(async fact => (await findings(ctx, fact, ['equipment'])).filter(r => r.state !== 'satisfied' && r.state !== 'pending').map(r => ({ relationshipId: fact.relationshipId, label: null, type: r.target, state: r.state, dueOn: r.dueOn, size: null, replacement: Boolean(r.evidence) }))))).flat();
});

/** Aggregate-only contribution for an already authorized counter subject. */
export async function ppeDueCountFor(ctx: OperationContext, input: { relationshipId: Id; asOf: LocalDate }) {
  const [fact] = await relationshipFacts(ctx, { relationshipIds: [input.relationshipId], on: input.asOf });
  return fact ? (await findings(ctx, fact, ['equipment'])).filter(r => r.state !== 'satisfied' && r.state !== 'pending').length : 0;
}

/** Contract for `learning`; do not read training evidence to tell learning what it must require. */
export const trainingRequirementSource = {
  key: 'safety',
  async requirementsFor(ctx: OperationContext, input: { relationshipId: Id; date: LocalDate }) {
    const [fact] = await relationshipFacts(ctx, { relationshipIds: [input.relationshipId], on: input.date });
    if (!fact) return [];
    const policy = await needs(ctx, fact);
    return policy.rules.filter(rule => rule.kind === 'training').map(rule => ({ certificationCode: rule.target, reason: rule.source, due: rule.dueOn }));
  },
};
