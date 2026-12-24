/**
 * Payroll Findings: computed when read from the run's latest Input Set and the registered checks,
 * frozen into the set at approval; waived only with a reason, by a holder of `huvela.payroll.waive`
 * who did not prepare the revision, and never when the check is not waivable. A waiver is stored
 * against the finding's key and fingerprint and lapses when the facts change.
 *
 * A finding about a relationship the viewer does not reach is shown without the person ("outside
 * your access"); a finding's params never carry an amount; a finding whose check reveals a
 * restricted fact is shown as "restricted payroll review required" to a viewer without
 * `huvela.payroll_restricted.read`.
 */
import { and, eq } from 'drizzle-orm';
import { authorize } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import { elementsForPayroll } from '../../pay';
import { codesOn } from '../engagements/engagements';
import { type InputSetRow, latestSet, movedSources, pull, readinessOf, setContent } from '../inputs/collect';
import { mappingOf } from '../inputs/mapping';
import { factTypes } from '../inputs/ports';
import { namesOf, reachableIn } from '../runs/access';
import { holdsFrozenSet, isOpenForInputs } from '../runs/domain/lifecycle';
import { refuse } from '../runs/errors';
import { actorId, payrollRunKind } from '../runs/kinds';
import { type RunRow, findRun, lockRun, markPreparer, preparersOf, runView } from '../runs/store';
import { type FindingContext, type FindingSeverity, findingChecks } from './ports';
import { payrollFindingWaiver } from './schema';

const RESTRICTED_READ = 'huvela.payroll_restricted.read';
const RESTRICTED_NOTICE = 'huvela.payroll.findings.restricted_review';

export interface FindingView {
  readonly key: string;
  readonly checkId: string;
  readonly labelKey: string;
  readonly severity: FindingSeverity;
  readonly waivable: boolean;
  /** Blocks submission and approval: a blocking finding that is not waived. */
  readonly blocking: boolean;
  readonly relationshipId: Id | null;
  readonly personId: Id | null;
  readonly personName: string | null;
  /** The finding is about someone outside the viewer's access: no person is shown. */
  readonly restricted: boolean;
  /** The check reveals a restricted fact; shown to a viewer without `payroll_restricted` as a review notice only. */
  readonly restrictedReview: boolean;
  readonly params: Readonly<Record<string, string | number>>;
  readonly fingerprint: string;
  readonly waiver: { readonly by: string; readonly at: string; readonly soleAuthority: boolean } | null;
}

/** The findings of a run computed from a set, with the waivers of its revision applied (no names, no access filtering). */
export async function evaluateFindings(ctx: OperationContext, run: RunRow, set: InputSetRow | null, options: { changedSinceSubmission?: readonly string[] } = {}): Promise<FindingView[]> {
  const content = set ? await setContent(ctx, set.id) : { facts: [], lines: [] };
  const entity = await getLegalEntity(ctx, { id: run.legalEntityId });
  const { elements, classificationRequired } = await elementsForPayroll(ctx, { legalEntityId: run.legalEntityId, elementIds: content.lines.map(line => line.elementId), date: run.periodFrom });
  const types = factTypes();
  const mapping = await mappingOf(ctx, run.legalEntityId);
  const population = [...new Map([...content.facts, ...content.lines].map(row => [row.relationshipId, { relationshipId: row.relationshipId, personId: row.personId }])).values()];
  const input: FindingContext = {
    run: runView(run),
    population,
    facts: content.facts,
    lines: content.lines,
    elements,
    classificationRequired,
    processorCodes: await codesOn(ctx, { engagementId: run.engagement.engagementId, date: run.periodFrom }),
    readiness: await readinessOf(ctx, run),
    unmapped: content.facts.filter(fact => types.get(fact.factType)?.mapped && !mapping.resolve(fact.factType, fact.qualifier)),
    currency: entity.currency,
    changedSinceSubmission: options.changedSinceSubmission ?? [],
  };
  const waivers = await ctx.tx.select().from(payrollFindingWaiver)
    .where(and(eq(payrollFindingWaiver.organizationId, ctx.organization.id), eq(payrollFindingWaiver.runId, run.id), eq(payrollFindingWaiver.revision, run.revision)));
  const out: FindingView[] = [];
  for (const check of findingChecks().filter(item => item.phase === 'before_handoff')) {
    for (const draft of await check.evaluate(ctx, input)) {
      const waiver = waivers.find(item => item.findingKey === draft.key && item.fingerprint === draft.fingerprint) ?? null;
      out.push({
        key: draft.key,
        checkId: check.id,
        labelKey: check.labelKey,
        severity: check.severity,
        waivable: check.waivable,
        blocking: check.severity === 'block' && (waiver === null || !check.waivable),
        relationshipId: draft.relationshipId ?? null,
        personId: draft.personId ?? null,
        personName: null,
        restricted: false,
        restrictedReview: check.restrictedReview === true,
        params: draft.params ?? {},
        fingerprint: draft.fingerprint,
        waiver: waiver && check.waivable ? { by: waiver.waivedBy, at: waiver.waivedAt, soleAuthority: waiver.soleAuthority } : null,
      });
    }
  }
  return out.sort((a, b) => Number(b.blocking) - Number(a.blocking) || (a.severity === b.severity ? 0 : a.severity === 'block' ? -1 : 1) || a.key.localeCompare(b.key));
}

/** The set the findings of a run are read from: the frozen one once approved, the candidate in review, the working one while open. */
export async function currentSet(ctx: OperationContext, run: RunRow): Promise<InputSetRow | null> {
  if (holdsFrozenSet(run.state)) return latestSet(ctx, run.id, ['frozen']);
  if (run.state === 'in_review') return latestSet(ctx, run.id, ['candidate']);
  return latestSet(ctx, run.id, ['working']);
}

/** Which sources moved since the candidate set was frozen (empty when nothing did, or outside review). */
export async function changesSinceCandidate(ctx: OperationContext, run: RunRow, candidate: InputSetRow | null): Promise<string[]> {
  if (run.state !== 'in_review' || !candidate) return [];
  return movedSources(await pull(ctx, run), candidate);
}

export interface FindingsView {
  readonly runId: Id;
  readonly revision: number;
  /** `live` while computed when read, `frozen` once the approval stored them. */
  readonly basis: 'live' | 'frozen' | 'none';
  readonly collectedAt: string | null;
  readonly findings: readonly FindingView[];
  readonly blocking: number;
  readonly warnings: number;
}

/** The findings of a run, for its page: frozen once approved, otherwise computed now. */
export const runFindings = defineQuery('payroll.runFindings', async (ctx, input: { runId: Id }): Promise<FindingsView> => {
  const run = await findRun(ctx, input.runId);
  const set = await currentSet(ctx, run);
  if (!set) return { runId: run.id, revision: run.revision, basis: 'none', collectedAt: null, findings: [], blocking: 0, warnings: 0 };
  let findings: FindingView[];
  if (set.state === 'frozen') findings = set.findings as unknown as FindingView[];
  else findings = await evaluateFindings(ctx, run, set, { changedSinceSubmission: await changesSinceCandidate(ctx, run, set) });
  const reachable = await reachableIn(ctx, set.id);
  const names = await namesOf(ctx, findings.flatMap(item => (item.personId && item.relationshipId && reachable.has(item.relationshipId) ? [item.personId] : [])));
  const restrictedAllowed = ctx.can(RESTRICTED_READ);
  const shown = findings.map((item) => {
    if (item.restrictedReview && !restrictedAllowed) return { ...item, labelKey: RESTRICTED_NOTICE, relationshipId: null, personId: null, personName: null, params: {}, restricted: false };
    if (!item.relationshipId) return item;
    if (!reachable.has(item.relationshipId)) return { ...item, relationshipId: null, personId: null, personName: null, restricted: true };
    return { ...item, personName: item.personId ? names.get(item.personId) ?? null : null };
  });
  return {
    runId: run.id,
    revision: run.revision,
    basis: set.state === 'frozen' ? 'frozen' : 'live',
    collectedAt: set.collectedAt,
    findings: shown,
    blocking: shown.filter(item => item.blocking).length,
    warnings: shown.filter(item => item.severity === 'warn').length,
  };
});

/**
 * Waives one waivable finding of an open run with a reason. Refused for the run's preparers:
 * whoever added entries, refreshed or submitted the revision cannot waive its findings. The waiver
 * itself counts as preparing the revision, so its author cannot approve it either.
 */
export const waiveFinding = defineCommand('payroll.waiveFinding', async (ctx, input: { runId: Id; findingKey: string; reason: string }): Promise<FindingView> =>
  writeWaiver(ctx, input, { authorise: true }));

/**
 * The waiver's write path: the run open, a reason, an actor who did not prepare the revision, a
 * waivable finding still there; then the waiver (with the finding's fingerprint) and the actor
 * marked a preparer. `waiveFinding` authorises it about the person; the demo story, whose loader
 * holds no Grant, writes through it directly.
 */
export async function writeWaiver(ctx: CommandContext, input: { runId: Id; findingKey: string; reason: string }, options: { authorise: boolean }): Promise<FindingView> {
  const run = await lockRun(ctx, input.runId);
  if (!isOpenForInputs(run.state)) throw refuse('domain_rule_violated', 'run_not_open');
  const reason = input.reason.trim();
  if (reason.length < 5) throw refuse('invalid_input', 'reason_required', ['reason']);
  const preparers = await preparersOf(ctx, run);
  if (preparers.userIds.has(actorId(ctx))) throw refuse('domain_rule_violated', 'waiver_by_preparer');
  const set = await currentSet(ctx, run);
  const finding = (await evaluateFindings(ctx, run, set)).find(item => item.key === input.findingKey);
  if (!finding) throw refuse('domain_rule_violated', 'finding_gone', ['findingKey']);
  if (!finding.waivable) throw refuse('domain_rule_violated', 'finding_not_waivable', ['findingKey']);
  if (finding.relationshipId && options.authorise) {
    await authorize(ctx, {
      capability: 'huvela.payroll.waive',
      subject: { personId: finding.personId, relationshipId: finding.relationshipId, legalEntityId: run.legalEntityId },
      classes: ['payroll_financial'],
    });
  }
  const id = newId();
  await ctx.tx.insert(payrollFindingWaiver).values({
    id,
    organizationId: ctx.organization.id,
    runId: run.id,
    revision: run.revision,
    findingKey: finding.key,
    fingerprint: finding.fingerprint,
    relationshipId: finding.relationshipId,
    personId: finding.personId,
    legalEntityId: run.legalEntityId,
    reason,
    waivedBy: actorId(ctx),
    waivedAt: ctx.clock.now(),
  });
  await markPreparer(ctx, run, 'finding_waived');
  await recordAuditEvent(ctx, {
    action: 'payroll.payroll_finding.waived',
    subject: { kind: payrollRunKind, id: run.id, legalEntityId: run.legalEntityId, ...(finding.personId ? { personId: finding.personId } : {}), ...(finding.relationshipId ? { employmentRelationshipId: finding.relationshipId } : {}) },
    reason: finding.key,
    changes: [{ table: payrollFindingWaiver, id, fields: [payrollFindingWaiver.findingKey, payrollFindingWaiver.reason] }],
  });
  return { ...finding, blocking: false, waiver: { by: actorId(ctx), at: ctx.clock.now(), soleAuthority: false } };
}

/** For commands: the blocking findings of a set, by key. */
export async function blockingKeys(ctx: OperationContext, run: RunRow, set: InputSetRow | null, changed: readonly string[] = []): Promise<{ all: FindingView[]; blocking: string[] }> {
  const all = await evaluateFindings(ctx, run, set, { changedSinceSubmission: changed });
  return { all, blocking: all.filter(item => item.blocking).map(item => item.key) };
}
