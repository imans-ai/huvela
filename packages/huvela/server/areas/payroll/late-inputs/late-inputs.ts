import { and, eq, sql } from 'drizzle-orm';
import { pgTable, uuid } from 'drizzle-orm/pg-core';
import { authorize, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { latestSet, movedSources, pull } from '../inputs/collect';
import { defineInputSource } from '../inputs/ports';
import { payrollInputFact } from '../inputs/schema';
import { holdsFrozenSet } from '../runs/domain/lifecycle';
import { notFound, refuse } from '../runs/errors';
import { contentHash } from '../runs/hash';
import { actorId, payrollInputFactKind } from '../runs/kinds';
import { namesOf } from '../runs/access';
import { payrollPeriods } from '../runs/periods';
import { openRunRow } from '../runs/runs';
import { type RunRow, carryPreparers, findRun, lockRun, moveRun, runAuditSubject } from '../runs/store';
import { type BenefitDifferenceReview, benefitDifferenceType, verifyBenefitDifference } from './benefit-difference';
import { DISPOSITIONS, type Disposition, payrollLateInputDecision as decisions } from './schema';

const membersTable = pgTable('payroll_late_members', { relationshipId: uuid('relationship_id'), personId: uuid('person_id'), legalEntityId: uuid('legal_entity_id') });

interface Member { readonly id: Id; readonly relationshipId: Id; readonly personId: Id }
interface Change {
  readonly member: Member;
  readonly key: string;
  readonly sources: readonly string[];
  readonly impactIds: readonly Id[];
}

type LateEvidence = (ctx: OperationContext, scope: { inputSetId: Id; relationshipId: Id }) => Promise<readonly Id[]>;
const evidenceSources = new Map<string, { streams: readonly string[]; read: LateEvidence }>();

/** Suppliers of immutable evidence references for a reviewed processor correction. */
export function registerLateInputEvidence(source: string, streams: readonly string[], read: LateEvidence): void {
  evidenceSources.set(source, { streams, read });
}

function signature(fact: { factType: string; qualifier?: string | null; quantity?: string | null; unit?: string | null;
  from?: string | null; to?: string | null; amount?: string | null; currency?: string | null;
  sourceRef?: string | null; detail?: Readonly<Record<string, unknown>>; }): string {
  return contentHash([fact.factType, fact.qualifier ?? '', fact.quantity ?? null, fact.unit ?? null,
    fact.from ?? null, fact.to ?? null, fact.amount ?? null, fact.amount ? fact.currency ?? null : null, fact.sourceRef ?? null, fact.detail ?? {}]);
}

/** Compare the frozen rows to current facts, keeping revision-only and watched-stream changes too. */
async function changes(ctx: OperationContext, run: RunRow) {
  if (!holdsFrozenSet(run.state)) return null;
  const frozen = await latestSet(ctx, run.id, ['frozen']);
  if (!frozen || frozen.revision !== run.revision) return null;
  const old = await ctx.tx.select().from(payrollInputFact).where(and(eq(payrollInputFact.organizationId, ctx.organization.id), eq(payrollInputFact.setId, frozen.id)));
  const fresh = await pull(ctx, run);
  const moved = movedSources(fresh, frozen);
  const impacts = run.lockId ? await payrollPeriods.impacts(ctx, { lockId: run.lockId, state: 'all' }) : [];
  const members = new Map(old.map(row => [row.relationshipId, { id: row.id, relationshipId: row.relationshipId, personId: row.personId }]));
  for (const member of fresh.population) {
    if (!members.has(member.relationshipId)) members.set(member.relationshipId, { id: member.relationshipId, ...member });
  }
  const detected: Change[] = [];
  const vectors = new Map<Id, Map<string, string>>();
  for (const member of members.values()) {
    const vector = new Map<string, string>();
    for (const source of moved) {
      const before = old.filter(row => row.relationshipId === member.relationshipId && row.source === source).map(row => signature({
        ...row, from: row.segmentFrom, to: row.segmentTo, amount: row.valueAmount, currency: row.valueCurrency,
      })).sort();
      const after = fresh.facts.filter(row => row.relationshipId === member.relationshipId && row.source === source).map(signature).sort();
      if (contentHash(before) !== contentHash(after)) vector.set(source, contentHash(after));
    }
    vectors.set(member.relationshipId, vector);
  }
  const revisionOnly = moved.filter(source => ![...vectors.values()].some(item => item.has(source)));
  for (const member of members.values()) {
    const vector = vectors.get(member.relationshipId)!;
    // A source that only exposes a revision needs review even if its exported fact values match.
    for (const source of revisionOnly) vector.set(source, fresh.revisions[source] ?? (source === 'mapping' ? fresh.mappingVersion : fresh.hash));
    const related = impacts.filter(impact => impact.subjectId === member.relationshipId || !members.has(impact.subjectId));
    if (vector.size === 0 && related.length === 0) continue;
    const impactIds = related.map(impact => impact.id).sort();
    const key = contentHash([[...vector.entries()].sort(), impactIds]);
    detected.push({ member, key, sources: [...vector.keys()].sort(), impactIds });
  }
  return { detected, impacts, moved, inputSetId: frozen.id };
}

export interface LateInputView {
  readonly key: string;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly personName: string | null;
  readonly periodKey: string;
  readonly runVersion: number;
  readonly sources: readonly string[];
  readonly impactCount: number;
  readonly disposition: Disposition | null;
  readonly targetRunId: Id | null;
  readonly reason?: string;
}

export const lateInputs = defineQuery('payroll.lateInputs', async (ctx, input: { runId?: Id }): Promise<readonly LateInputView[]> => {
  if (!input.runId) return [];
  const run = await findRun(ctx, input.runId);
  const found = await changes(ctx, run);
  if (!found || found.detected.length === 0) return [];
  const values = sql.join(found.detected.map(({ member }) => sql`(${member.relationshipId}::uuid, ${member.personId}::uuid, ${run.legalEntityId}::uuid)`), sql`, `);
  const visible = await readWithAccess<Member>(ctx, {
    capability: 'huvela.payroll.view', subjectKind: payrollInputFactKind,
    subject: { person: membersTable.personId, relationship: membersTable.relationshipId, legalEntity: membersTable.legalEntityId }, tables: [],
    query: ({ where, select }) => ctx.tx.select({ id: sql<Id>`${membersTable.relationshipId}`, relationshipId: sql<Id>`${membersTable.relationshipId}`,
      personId: sql<Id>`${membersTable.personId}`, ...select, accessPersonId: sql`${membersTable.personId}` })
      .from(sql`(values ${values}) as "payroll_late_members"("relationship_id", "person_id", "legal_entity_id")`).where(where),
  });
  type Decision = Pick<typeof decisions.$inferSelect, 'id' | 'relationshipId' | 'changeKey' | 'disposition' | 'targetRunId' | 'reason'>;
  const recorded = await readWithAccess<Decision>(ctx, {
    capability: 'huvela.payroll.view', subjectKind: payrollInputFactKind,
    subject: { person: decisions.personId, relationship: decisions.relationshipId, legalEntity: decisions.legalEntityId }, tables: [decisions],
    query: ({ where, select }) => ctx.tx.select({ id: decisions.id, relationshipId: decisions.relationshipId, changeKey: decisions.changeKey,
      disposition: decisions.disposition, targetRunId: decisions.targetRunId, reason: decisions.reason, ...select })
      .from(decisions).where(and(eq(decisions.organizationId, ctx.organization.id), eq(decisions.runId, run.id), eq(decisions.revision, run.revision), where)),
  });
  const allowed = new Set(visible.map(row => row.relationshipId));
  const names = await namesOf(ctx, visible.flatMap(row => (row.personId ? [row.personId] : [])));
  return found.detected.filter(change => allowed.has(change.member.relationshipId)).map(({ member, key, sources, impactIds }) => {
    const decision = recorded.find(row => row.relationshipId === member.relationshipId && row.changeKey === key);
    return { key, relationshipId: member.relationshipId, personId: member.personId, personName: names.get(member.personId) ?? null,
      periodKey: run.periodKey, runVersion: run.version, sources,
      impactCount: impactIds.length, disposition: decision?.disposition ?? null, targetRunId: decision?.targetRunId ?? null,
      ...(decision?.reason === undefined ? {} : { reason: decision.reason }),
    };
  });
});

/** Backstop used by the existing package and result lifecycle after the revision check. */
export async function pendingLateSources(ctx: OperationContext, run: RunRow): Promise<readonly string[]> {
  const found = await changes(ctx, run);
  if (!found) return [];
  if (found.detected.length === 0) return found.moved;
  const recorded = await ctx.tx.select().from(decisions).where(and(eq(decisions.organizationId, ctx.organization.id), eq(decisions.runId, run.id), eq(decisions.revision, run.revision)));
  const unresolved = found.detected.filter(change => !recorded.some(row => row.relationshipId === change.member.relationshipId && row.changeKey === change.key
    && (row.disposition !== 'new_result_requested' || (run.resultReceivedAt !== null && run.resultReceivedAt > row.decidedAt))));
  return [...new Set(unresolved.flatMap(change => change.sources.length ? change.sources : ['period_impact']))].sort();
}

export interface DecideLateInput {
  readonly runId: Id;
  readonly relationshipId: Id;
  readonly key: string;
  readonly disposition: Disposition;
  readonly reason: string;
  readonly targetRunId?: Id;
  readonly benefitDifference?: BenefitDifferenceReview;
}

async function disposeLateInput(ctx: CommandContext, input: DecideLateInput): Promise<{ id: Id; targetRunId: Id | null }> {
  const run = await lockRun(ctx, input.runId);
  ctx.expectVersion(run.version);
  const reason = input.reason.trim();
  if (!reason || reason.length > 500) throw refuse('invalid_input', 'reason_required', ['reason']);
  if (!DISPOSITIONS.includes(input.disposition)) throw refuse('invalid_input', 'late_disposition');
  const found = await changes(ctx, run);
  const change = found?.detected.find(item => item.member.relationshipId === input.relationshipId && item.key === input.key);
  if (!change) throw notFound('late_input');
  const { relationshipId, personId } = change.member;
  await authorize(ctx, { capability: input.disposition === 'no_effect' ? 'huvela.payroll.prepare' : 'huvela.payroll.approve',
    subject: { relationshipId, personId, legalEntityId: run.legalEntityId }, classes: ['payroll_financial'] });
  const prior = await ctx.tx.select().from(decisions).where(and(eq(decisions.organizationId, ctx.organization.id), eq(decisions.runId, run.id), eq(decisions.revision, run.revision)));
  if (prior.some(row => row.relationshipId === relationshipId && row.changeKey === change.key)) throw refuse('domain_rule_violated', 'late_already_decided');
  let targetRunId: Id | null = null;
  if (input.benefitDifference && input.disposition !== 'difference_on') throw refuse('invalid_input', 'late_disposition');
  const evidence: Record<string, readonly Id[]> = {};
  const reopen = input.disposition === 'revised_package' || input.disposition === 'reopened';
  if (run.state === 'approved' && !reopen && input.disposition !== 'no_effect') throw refuse('domain_rule_violated', 'late_disposition');
  if (reopen) {
    if ((run.state !== 'approved' && run.state !== 'handed_off') || !run.lockId) throw refuse('domain_rule_violated', 'late_disposition');
    await payrollPeriods.reopen(ctx, { lockId: run.lockId, reason });
    await carryPreparers(ctx, run, run.revision + 1);
    await moveRun(ctx, run, 'open', { action: 'late_revision', set: { revision: run.revision + 1, lockId: null, approvalCaseId: null,
      approvedAt: null, approvedBy: null, submittedAt: null, submittedBy: null, handedOffAt: null, soleAuthority: false,
    } });
  }
  else if (input.disposition === 'new_result_requested') {
    if (run.state !== 'result_received') throw refuse('domain_rule_violated', 'late_disposition');
  }
  else if (input.disposition === 'difference_on') {
    if (!input.targetRunId || input.targetRunId === run.id) throw refuse('invalid_input', 'late_target');
    const target = await lockRun(ctx, input.targetRunId);
    if (target.state !== 'open' || target.runKind !== 'regular' || target.payScheduleId !== run.payScheduleId || target.periodFrom <= run.periodTo) {
      throw refuse('domain_rule_violated', 'late_target');
    }
    targetRunId = target.id;
  }
  else if (input.disposition === 'supplementary_run') {
    const target = await openRunRow(ctx, { legalEntityId: run.legalEntityId, payScheduleId: run.payScheduleId,
      periodDate: run.periodFrom, runKind: 'supplementary', triggerRef: `late:${run.id}:${run.revision}:${relationshipId}:${change.key}`,
    }, undefined, { personId, relationshipId });
    targetRunId = target.id;
  }
  if (targetRunId && found) {
    const impactedStreams = found.impacts.filter(impact => change.impactIds.includes(impact.id)).map(impact => impact.stream);
    for (const [source, supplier] of evidenceSources) {
      if (!change.sources.includes(source) && !supplier.streams.some(stream => impactedStreams.includes(stream))) continue;
      const refs = await supplier.read(ctx, { inputSetId: found.inputSetId, relationshipId });
      if (refs?.length) evidence[source] = refs;
    }
  }
  let benefitDifference: typeof decisions.$inferInsert.benefitDifference;
  if (input.benefitDifference) {
    if (!found || !targetRunId || !evidence.benefits?.includes(input.benefitDifference.snapshotId)
      || prior.some(row => row.benefitSnapshotId === input.benefitDifference?.snapshotId)) {
      throw refuse('domain_rule_violated', 'benefit_difference_evidence');
    }
    const target = await findRun(ctx, targetRunId);
    const verified = await verifyBenefitDifference(ctx, { ...input.benefitDifference, inputSetId: found.inputSetId,
      legalEntityId: run.legalEntityId, relationshipId, targetFrom: target.periodFrom, targetTo: target.periodTo });
    if (!verified) throw refuse('domain_rule_violated', 'benefit_difference_evidence');
    benefitDifference = { ...verified, inputSetId: found.inputSetId };
  }
  const [saved] = await ctx.tx.insert(decisions).values({ organizationId: ctx.organization.id, runId: run.id, revision: run.revision,
    legalEntityId: run.legalEntityId, relationshipId, personId, changeKey: change.key, disposition: input.disposition, targetRunId, reason,
    decidedAt: ctx.clock.now(), decidedBy: actorId(ctx), evidence, benefitDifference, benefitSnapshotId: benefitDifference?.snapshotId,
  }).returning();
  const row = saved!;
  await recordAuditEvent(ctx, { action: 'payroll.late_input.decided', subject: runAuditSubject({ ...run, relationshipId, personId }),
    changes: [{ table: decisions, id: row.id, fields: [decisions.disposition, decisions.targetRunId, decisions.reason, decisions.evidence, decisions.benefitDifference] }],
  });
  // Entity-wide impacts stay open until all affected relationships have been disposed.
  if (!reopen && (targetRunId || input.disposition === 'no_effect')) {
    for (const impact of found?.impacts ?? []) {
      if (impact.resolution || !change.impactIds.includes(impact.id)) continue;
      const affected = found?.detected.filter(item => item.impactIds.includes(impact.id)) ?? [];
      const handled = affected.map(item => [row, ...prior].find(decision => decision.relationshipId === item.member.relationshipId && decision.changeKey === item.key));
      if (handled.every(decision => decision && (decision.targetRunId || decision.disposition === 'no_effect'))) {
        await payrollPeriods.resolveImpact(ctx, { impactId: impact.id, resolution: handled.some(decision => decision?.targetRunId) ? 'adjusted' : 'no_effect' });
      }
    }
  }
  return { id: row.id, targetRunId };
}

export const decideLateInput = defineCommand('payroll.decideLateInput', disposeLateInput);

/** Creates the same-period correction and records the Late Input's disposition atomically. */
export const openSupplementaryRun = defineCommand('payroll.openSupplementaryRun', async (ctx, input: Omit<DecideLateInput, 'disposition' | 'targetRunId' | 'benefitDifference'>): Promise<{ runId: Id }> => {
  const result = await disposeLateInput(ctx, { ...input, disposition: 'supplementary_run' });
  if (!result.targetRunId) throw refuse('domain_rule_violated', 'late_target');
  return { runId: result.targetRunId };
});

/** Amounts are sent only on explicitly reviewed, evidence-backed Difference Lines. */
export const lateCorrectionSource = defineInputSource({
  id: 'late', labelKey: 'huvela.payroll.late.title', streams: [],
  factTypes: [{ type: 'late.processor_notice', labelKey: 'huvela.payroll.late.processor_notice', unit: 'none', mapped: false },
    { type: benefitDifferenceType, labelKey: 'huvela.benefits.payroll.employee_contribution', unit: 'amount', mapped: false }],
  async population(ctx, scope) {
    return ctx.tx.select({ personId: decisions.personId, relationshipId: decisions.relationshipId }).from(decisions)
      .where(and(eq(decisions.organizationId, ctx.organization.id), eq(decisions.targetRunId, scope.runId)));
  },
  readiness: async () => ({ state: 'ready' }),
  async collect(ctx, scope) {
    const rows = await ctx.tx.select().from(decisions).where(and(eq(decisions.organizationId, ctx.organization.id), eq(decisions.targetRunId, scope.runId)));
    const facts = await Promise.all(rows.sort((a, b) => a.id.localeCompare(b.id)).map(async (row) => {
      const origin = await findRun(ctx, row.runId);
      const detail = { originPeriod: origin.periodKey, originRunId: origin.id, revision: row.revision, description: row.reason, evidence: row.evidence };
      const member = { personId: row.personId, relationshipId: row.relationshipId, sourceRef: row.id };
      const pinned = row.benefitDifference;
      if (!pinned) return { ...member, factType: 'late.processor_notice', detail };
      const verified = await verifyBenefitDifference(ctx, { ...pinned, legalEntityId: row.legalEntityId,
        relationshipId: row.relationshipId, targetFrom: scope.periodFrom, targetTo: scope.periodTo });
      if (!verified || contentHash(verified) !== contentHash({ snapshotId: pinned.snapshotId, amount: pinned.amount, currency: pinned.currency,
        elementId: pinned.elementId, classificationId: pinned.classificationId, authorisationId: pinned.authorisationId })) {
        throw refuse('domain_rule_violated', 'benefit_difference_evidence');
      }
      return { ...member, factType: benefitDifferenceType, amount: pinned.amount, currency: pinned.currency, unit: 'amount',
        from: origin.periodFrom, to: origin.periodTo,
        detail: { ...detail, elementId: pinned.elementId, derivation: { kind: 'benefit_difference', ...pinned } } };
    }));
    return { facts, readings: [], watches: [], revision: contentHash(facts) };
  },
});
