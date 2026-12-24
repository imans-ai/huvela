/**
 * Payroll Runs (ADR 0052): open a run for a Pay Schedule, a Pay Period and a Run Kind; refresh its
 * working inputs; submit it (the candidate Input Set is frozen and the Approval Case opens;
 * approval, lock and package identity are the case's effect, `approval.ts`); cancel it. Closing a
 * run is the `statements` group's. The board and the run's page read here.
 *
 * Routes check the Host Permissions (`huvela.payroll.view`, `.prepare`); per-person content is read
 * through the access module (`inputSet`, `runPerson`), so a viewer sees only the relationships of
 * their Grants and never an amount without `payroll_financial`. Audit events name fields, never
 * amounts.
 */
import { type SQL, and, asc, desc, eq, gte, inArray, isNull, lte, ne } from 'drizzle-orm';
import { type ProjectedRow, authorize, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { cancelCase } from '../../../kernel/approvals';
import { calendarOfLegalEntity, deadline } from '../../../kernel/calendar';
import { HuvelaError } from '../../../kernel/errors';
import { dataset, portFor } from '../../../kernel/country';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { type LegalEntityView, getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { facts as relationshipFacts } from '../../people';
import { type PayPeriod, getPaySchedule, payElements, payPeriods } from '../../pay';
import { engagementFor } from '../engagements/engagements';
import { latestSet, pull, readinessOf, storeSet } from '../inputs/collect';
import { inputSources } from '../inputs/ports';
import { payrollEntry, payrollInputFact, payrollInputLine, payrollInputSet } from '../inputs/schema';
import { blockingKeys, currentSet } from '../findings/findings';
import { namesOf, reachableIn } from './access';
import { openApproval } from './approval';
import { type DeadlineState, type RunState, isOpenForInputs } from './domain/lifecycle';
import { notFound, refuse } from './errors';
import { actorId, payrollEntryKind, payrollInputFactKind, payrollInputLineKind, payrollToday } from './kinds';
import { payrollPeriods } from './periods';
import { type PayrollCalendarPort, type RunKindDefinition, payrollCalendarPort } from './ports';
import { payrollRun } from './schema';
import { type RunRow, type RunView, findRun, lockRun, markPreparer, moveRun, runAuditSubject, runView } from './store';

const RECORDS_ONLY: PayrollCalendarPort = {
  runKinds: () => [{ code: 'regular', labelKey: 'huvela.payroll.run_kinds.regular', population: true }],
  deadlinesDataset: null,
  paymentDeadline: () => ({ status: 'none' }),
};

/** The serving `payroll.calendar` for a country (the `generic` pack's, or `regular` only). */
export function calendarPortFor(country: string, date: LocalDate): PayrollCalendarPort {
  try {
    return portFor({ country }, payrollCalendarPort, date);
  }
  catch (error) {
    if (HuvelaError.is(error, 'unsupported')) return RECORDS_ONLY;
    throw error;
  }
}

/** The Run Kinds a Legal Entity may open on a date. */
export const runKinds = defineQuery('payroll.runKinds', async (ctx, input: { legalEntityId?: Id | null; date?: LocalDate | null }): Promise<readonly RunKindDefinition[]> => {
  // Before a Legal Entity is chosen there is no pack to ask.
  if (!input.legalEntityId) return [];
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const date = input.date ? LocalDate.parse(input.date) : payrollToday(ctx);
  return calendarPortFor(entity.country, date).runKinds(date);
});

/**
 * A run's statutory payment deadline: the pack's rule from its deadline dataset in force on the
 * period's last day, evaluated on the Legal Entity's calendar. A rule the dataset leaves unsettled,
 * a stale dataset or calendar, is `unconfirmed`: no date is computed.
 */
async function paymentDeadlineOf(ctx: OperationContext, entity: LegalEntityView, calendar: PayrollCalendarPort, input: { runKind: string; period: PayPeriod }): Promise<{ date: LocalDate | null; status: DeadlineState }> {
  if (!calendar.deadlinesDataset) return { date: null, status: 'none' };
  const found = dataset(entity, calendar.deadlinesDataset, input.period.to);
  if (found.status !== 'found') return { date: null, status: 'unconfirmed' };
  const answer = calendar.paymentDeadline({ runKind: input.runKind, periodFrom: input.period.from, periodTo: input.period.to, content: found.content });
  if (answer.status === 'none') return { date: null, status: 'none' };
  if (answer.status === 'unconfirmed') return { date: null, status: 'unconfirmed' };
  const computed = await deadline(ctx, { calendar: await calendarOfLegalEntity(ctx, { legalEntityId: entity.id }), rule: answer.rule, anchor: answer.anchor });
  return computed.status === 'found' ? { date: computed.date, status: 'known' } : { date: null, status: 'unconfirmed' };
}

// ---------------------------------------------------------------------------------------------
// Opening

export interface OpenRunInput {
  readonly legalEntityId: Id;
  readonly payScheduleId: Id;
  /** Any day of the Pay Period. */
  readonly periodDate: LocalDate;
  readonly runKind: string;
  /** An Individual Run's relationship (`vacation`, `termination`). */
  readonly relationshipId?: Id | null;
  readonly triggerRef?: string | null;
  /** For demo data. */
  readonly id?: Id;
}

export interface IndividualRunSnapshot {
  readonly detail: Readonly<Record<string, unknown>>;
  readonly payBy: LocalDate;
}

/**
 * Opens a run. Refused when the kind is not one the pack registers, when a population run of the
 * same schedule, period and kind exists and is not cancelled (a relationship belongs to one run of
 * each population kind per period), and when an Individual Run is asked without its relationship.
 * The engagement in force is copied onto the run; the statutory payment deadline is computed on the
 * Legal Entity's calendar when the pack has one.
 */
export const openRun = defineCommand('payroll.openRun', async (ctx, input: OpenRunInput): Promise<RunView> => runView(await openRunRow(ctx, input)));

export async function openRunRow(ctx: CommandContext, input: OpenRunInput, snapshot?: IndividualRunSnapshot & { source?: 'vacation_programming' }, correction?: { relationshipId: Id; personId: Id }): Promise<RunRow> {
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const schedule = await getPaySchedule(ctx, { id: input.payScheduleId });
  if (schedule.legalEntityId !== entity.id) throw refuse('domain_rule_violated', 'schedule_other_entity', ['payScheduleId']);
  const date = LocalDate.parse(input.periodDate);
  const [period] = await payPeriods(ctx, { payScheduleId: schedule.id, from: date, to: date });
  if (!period) throw refuse('invalid_input', 'period', ['periodDate']);
  const calendar = calendarPortFor(entity.country, period.from);
  const declared = calendar.runKinds(date).find(item => item.code === input.runKind);
  const kind: RunKindDefinition | undefined = declared ?? (correction && input.runKind === 'supplementary'
    ? { code: 'supplementary', population: true, labelKey: 'huvela.payroll.late.dispositions.supplementary_run' }
    : undefined);
  if (!kind) throw refuse('domain_rule_violated', 'run_kind', ['runKind']);
  if ((kind.opensFrom && date < kind.opensFrom) || (kind.opensThrough && date > kind.opensThrough)) {
    throw refuse('domain_rule_violated', 'run_kind_window', ['periodDate']);
  }
  let relationshipId: Id | null = correction?.relationshipId ?? null;
  let personId: Id | null = correction?.personId ?? null;
  if (!kind.population) {
    if (!input.relationshipId) throw refuse('invalid_input', 'relationship_required', ['relationshipId']);
    const found = await relationshipFacts(ctx, { relationshipId: input.relationshipId, date, groups: [] });
    if (found.legalEntityId !== entity.id) throw refuse('domain_rule_violated', 'relationship_other_entity', ['relationshipId']);
    relationshipId = found.relationshipId;
    personId = found.personId;
    // The vacation subscriber supplies a snapshot read from the confirmed Time Off grant.
    if (kind.code !== 'vacation' || snapshot?.source !== 'vacation_programming') {
      await authorize(ctx, { capability: 'huvela.payroll.prepare', subject: { legalEntityId: entity.id, relationshipId, personId }, classes: ['payroll_financial'] });
    }
    if (!snapshot || !input.triggerRef) throw refuse('invalid_input', 'individual_trigger_required');
  }
  const conditions: SQL[] = [
    eq(payrollRun.organizationId, ctx.organization.id),
    eq(payrollRun.payScheduleId, schedule.id),
    eq(payrollRun.periodKey, period.key),
    eq(payrollRun.runKind, kind.code),
    ne(payrollRun.state, 'cancelled'),
  ];
  conditions.push(relationshipId ? eq(payrollRun.relationshipId, relationshipId) : isNull(payrollRun.relationshipId));
  if (relationshipId && input.triggerRef) conditions.push(eq(payrollRun.triggerRef, input.triggerRef));
  if (kind.code.startsWith('thirteenth_')) {
    const year = LocalDate.parts(date).year;
    conditions[2] = and(gte(payrollRun.periodFrom, LocalDate.of(year, 1, 1)), lte(payrollRun.periodFrom, LocalDate.of(year, 12, 31)))!;
  }
  const [existing] = await ctx.tx.select().from(payrollRun).where(and(...conditions)).limit(1);
  if (existing && (kind.population || input.triggerRef)) {
    if (relationshipId && input.triggerRef && snapshot) {
      await recordRepeated(ctx, existing);
      return existing;
    }
    throw refuse('domain_rule_violated', 'run_exists', ['runKind']);
  }
  const due = await paymentDeadlineOf(ctx, entity, calendar, { runKind: kind.code, period });
  const engagement = await engagementFor(ctx, { legalEntityId: entity.id, date: period.from, runKind: kind.code });
  const [created] = await ctx.tx.insert(payrollRun).values({
    id: input.id ?? newId(),
    organizationId: ctx.organization.id,
    legalEntityId: entity.id,
    payScheduleId: schedule.id,
    periodKey: period.key,
    periodFrom: period.from,
    periodTo: period.to,
    cutOff: period.cutOff,
    paymentDate: snapshot?.payBy ?? (kind.planningPayBy ? LocalDate.min(kind.planningPayBy, period.paymentDate) : period.paymentDate),
    paymentDeadline: due.date,
    paymentDeadlineStatus: due.status,
    runKind: kind.code,
    relationshipId,
    personId,
    triggerRef: input.triggerRef?.trim() || null,
    individualInputs: snapshot?.detail,
    state: 'open',
    engagement,
  }).onConflictDoNothing().returning();
  if (!created) {
    if (relationshipId && input.triggerRef) {
      const prior = await findIndividualRun(ctx, kind.code, relationshipId, input.triggerRef);
      if (prior) {
        await recordRepeated(ctx, prior);
        return prior;
      }
    }
    throw refuse('domain_rule_violated', 'run_exists', ['runKind']);
  }
  const row = created;
  await markPreparer(ctx, row, 'opened');
  await recordOpened(ctx, row);
  return row;
}

export async function findIndividualRun(ctx: OperationContext, kind: string, relationshipId: Id, triggerRef: string): Promise<RunRow | undefined> {
  const [row] = await ctx.tx.select().from(payrollRun).where(and(
    eq(payrollRun.organizationId, ctx.organization.id), eq(payrollRun.runKind, kind),
    eq(payrollRun.relationshipId, relationshipId), eq(payrollRun.triggerRef, triggerRef),
  )).limit(1);
  return row;
}

export async function recordRepeated(ctx: CommandContext, row: RunRow): Promise<void> {
  await recordAuditEvent(ctx, { action: 'payroll.payroll_run.request_repeated', subject: runAuditSubject(row) });
}

async function recordOpened(ctx: CommandContext, row: RunRow): Promise<void> {
  await recordAuditEvent(ctx, {
    action: 'payroll.payroll_run.opened',
    subject: runAuditSubject(row),
    changes: [{ table: payrollRun, id: row.id, fields: [payrollRun.periodKey, payrollRun.runKind, payrollRun.state, payrollRun.engagement,
      ...(row.individualInputs ? [payrollRun.individualInputs] : []),
    ] }],
  });
}

// ---------------------------------------------------------------------------------------------
// Inputs

/** Pulls every source again and stores the run's working Input Set (an open run only). */
export const refreshInputs = defineCommand('payroll.refreshInputs', async (ctx, input: { runId: Id }): Promise<{ runId: Id; setId: Id; collectedAt: string }> => {
  const run = await lockRun(ctx, input.runId);
  if (!isOpenForInputs(run.state)) throw refuse('domain_rule_violated', 'run_not_open');
  const set = await storeSet(ctx, run, await pull(ctx, run), 'working');
  await markPreparer(ctx, run, 'refreshed');
  await recordAuditEvent(ctx, {
    action: 'payroll.payroll_run.refreshed',
    subject: runAuditSubject(run),
    changes: [{ table: payrollInputSet, id: set.id, fields: [payrollInputSet.contentHash, payrollInputSet.sourceRevisions] }],
  });
  return { runId: run.id, setId: set.id, collectedAt: set.collectedAt };
});

// ---------------------------------------------------------------------------------------------
// Submission

/**
 * Submits an open run: collects the candidate Input Set (every source's revision frozen), refuses
 * while a blocking finding is not waived (the refusal lists their keys), records the submitter as a
 * preparer and opens the Approval Case `payroll.run_approval` with the run as subject and no member
 * relationships. Approval, the Period Lock and the package identity happen in the case's effect.
 */
export const submitRun = defineCommand('payroll.submitRun', async (ctx, input: { runId: Id }): Promise<RunView> => {
  const run = await lockRun(ctx, input.runId);
  ctx.expectVersion(run.version);
  if (run.state !== 'open') throw refuse('domain_rule_violated', 'run_not_open');
  const collection = await pull(ctx, run);
  if (collection.population.length === 0) throw refuse('domain_rule_violated', 'run_empty');
  const candidate = await storeSet(ctx, run, collection, 'candidate');
  const { blocking } = await blockingKeys(ctx, run, candidate);
  if (blocking.length > 0) {
    throw new HuvelaError('domain_rule_violated', {
      i18nKey: 'huvela.payroll.errors.blocking_findings',
      params: { count: blocking.length },
      message: 'payroll: blocking findings',
      details: { rule: 'blocking_findings', findings: blocking },
    });
  }
  await markPreparer(ctx, run, 'submitted');
  const caseId = await openApproval(ctx, run, candidate.contentHash);
  if (!caseId) throw refuse('domain_rule_violated', 'approval_not_coverable');
  const moved = await moveRun(ctx, run, 'in_review', {
    action: 'submitted',
    set: { submittedAt: ctx.clock.now(), submittedBy: actorId(ctx), approvalCaseId: caseId, changedSinceSubmission: [] },
  });
  return runView(moved);
});

// ---------------------------------------------------------------------------------------------
// Cancel

/** Cancels a run that was not handed off, with a reason: its open case is cancelled and its lock reopened. */
export const cancelRun = defineCommand('payroll.cancelRun', async (ctx, input: { runId: Id; reason: string }): Promise<RunView> => {
  let run = await lockRun(ctx, input.runId);
  ctx.expectVersion(run.version);
  const reason = input.reason.trim();
  if (reason.length === 0) throw refuse('invalid_input', 'reason_required', ['reason']);
  if (!(['open', 'in_review', 'approved'] as RunState[]).includes(run.state)) throw refuse('domain_rule_violated', 'run_state', null, { state: run.state });
  if (run.state === 'in_review' && run.approvalCaseId) {
    await cancelCase(ctx, { caseId: run.approvalCaseId, reason });
    run = await lockRun(ctx, run.id);
  }
  if (run.lockId) await payrollPeriods.reopen(ctx, { lockId: run.lockId, reason });
  const moved = await moveRun(ctx, run, 'cancelled', { action: 'cancelled', reason, set: { cancelledReason: reason } });
  return runView(moved);
});

// ---------------------------------------------------------------------------------------------
// Board and run page

export interface RunBoardRow extends RunView {
  readonly legalEntityName: string;
  readonly people: number;
  readonly blocking: number | null;
  readonly warnings: number | null;
  /** The next thing to do, as a copy key: `refresh`, `submit`, `decide`, `dispatch`, `await_result`, `match`, `accept`, `publish`, `payment`, `close`. */
  readonly next: string | null;
  readonly overdue: boolean;
}

function nextStep(row: RunRow): string | null {
  switch (row.state) {
    case 'open': return 'submit';
    case 'in_review': return 'decide';
    case 'approved': return 'dispatch';
    case 'handed_off': return 'await_result';
    case 'result_received': return 'accept';
    case 'result_accepted': {
      if (row.publication !== 'complete' && row.publication !== 'waived') return 'publish';
      if (row.payment !== 'confirmed' && row.payment !== 'waived') return 'payment';
      return 'close';
    }
    default: return null;
  }
}

/**
 * The run board: runs by Legal Entity and period (newest first), with state, the people in the
 * current set, findings counts (live for open runs and runs in review, frozen afterwards), the
 * publication and payment facts, the deadline and the next step. Individual Runs are a filter.
 */
export const runBoard = defineQuery('payroll.runBoard', async (ctx, input: { legalEntityId?: Id | null; individual?: boolean | null; state?: RunState | null; from?: LocalDate | null; to?: LocalDate | null }): Promise<readonly RunBoardRow[]> => {
  const today = payrollToday(ctx);
  const from = input.from ? LocalDate.parse(input.from) : LocalDate.addMonths(LocalDate.startOfMonth(today), -6);
  const rows = await ctx.tx.select().from(payrollRun)
    .where(and(
      eq(payrollRun.organizationId, ctx.organization.id),
      gte(payrollRun.periodTo, from),
      ...(input.to ? [lte(payrollRun.periodFrom, LocalDate.parse(input.to))] : []),
      ...(input.legalEntityId ? [eq(payrollRun.legalEntityId, input.legalEntityId)] : []),
      ...(input.state ? [eq(payrollRun.state, input.state)] : []),
      ...(input.individual === true ? [ne(payrollRun.runKind, 'regular')] : []),
    ))
    .orderBy(desc(payrollRun.periodFrom), asc(payrollRun.legalEntityId), asc(payrollRun.runKind));
  const names = new Map<Id, string>();
  const out: RunBoardRow[] = [];
  for (const row of rows) {
    if (input.individual === true && row.relationshipId === null) continue;
    if (!names.has(row.legalEntityId)) names.set(row.legalEntityId, (await getLegalEntity(ctx, { id: row.legalEntityId })).displayName);
    const set = await currentSet(ctx, row);
    const people = set
      ? (await ctx.tx.selectDistinct({ id: payrollInputFact.relationshipId }).from(payrollInputFact)
          .where(and(eq(payrollInputFact.organizationId, ctx.organization.id), eq(payrollInputFact.setId, set.id)))).length
      : 0;
    let blocking: number | null = null;
    let warnings: number | null = null;
    if (set?.state === 'frozen') {
      const snapshot = set.findings as unknown as { blocking: boolean; severity: string }[];
      blocking = snapshot.filter(item => item.blocking).length;
      warnings = snapshot.filter(item => item.severity === 'warn').length;
    }
    else if (set && (row.state === 'open' || row.state === 'in_review')) {
      const { all } = await blockingKeys(ctx, row, set);
      blocking = all.filter(item => item.blocking).length;
      warnings = all.filter(item => item.severity === 'warn').length;
    }
    const due = row.paymentDeadline ?? row.paymentDate;
    out.push({
      ...runView(row),
      legalEntityName: names.get(row.legalEntityId)!,
      people,
      blocking,
      warnings,
      next: nextStep(row),
      overdue: row.state !== 'closed' && row.state !== 'cancelled' && row.payment !== 'confirmed' && LocalDate.compare(today, due) > 0,
    });
  }
  return out;
});

export interface RunDetail extends RunView {
  readonly legalEntityName: string;
  readonly payScheduleName: string;
  readonly runKindLabelKey: string | null;
  readonly individualPersonName: string | null;
  readonly set: {
    readonly id: Id;
    readonly state: string;
    readonly collectedAt: string;
    readonly contentHash: string;
    readonly people: number;
    readonly lines: number;
    readonly sources: readonly { readonly id: string; readonly labelKey: string; readonly revision: string | null; readonly readiness: string; readonly reasonKey: string | null }[];
  } | null;
  /** What the viewer may do next on this run, by permission and state (the commands decide again). */
  readonly entries: number;
}

/** One run for its page: the run, its current set's summary with each source's readiness and revision. */
export const runDetail = defineQuery('payroll.run', async (ctx, input: { runId: Id }): Promise<RunDetail> => {
  const row = await findRun(ctx, input.runId);
  const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
  const schedule = await getPaySchedule(ctx, { id: row.payScheduleId });
  const kind = calendarPortFor(entity.country, row.periodFrom).runKinds(row.periodFrom).find(item => item.code === row.runKind);
  const set = await currentSet(ctx, row);
  const readiness = await readinessOf(ctx, row);
  let summary: RunDetail['set'] = null;
  if (set) {
    const people = await ctx.tx.selectDistinct({ id: payrollInputFact.relationshipId }).from(payrollInputFact)
      .where(and(eq(payrollInputFact.organizationId, ctx.organization.id), eq(payrollInputFact.setId, set.id)));
    const lines = await ctx.tx.select({ id: payrollInputLine.id }).from(payrollInputLine)
      .where(and(eq(payrollInputLine.organizationId, ctx.organization.id), eq(payrollInputLine.setId, set.id)));
    summary = {
      id: set.id,
      state: set.state,
      collectedAt: set.collectedAt,
      contentHash: set.contentHash,
      people: people.length,
      lines: lines.length,
      sources: inputSources().map((source) => {
        const state = readiness.get(source.id);
        return {
          id: source.id,
          labelKey: source.labelKey,
          revision: set.sourceRevisions[source.id] ?? null,
          readiness: state?.state ?? 'not_applicable',
          reasonKey: state?.state === 'not_ready' ? state.reasonKey : null,
        };
      }),
    };
  }
  const entries = await ctx.tx.select({ id: payrollEntry.id }).from(payrollEntry)
    .where(and(eq(payrollEntry.organizationId, ctx.organization.id), eq(payrollEntry.runId, row.id), isNull(payrollEntry.removedAt)));
  let individualPersonName: string | null = null;
  if (row.personId && row.relationshipId && set && (await reachableIn(ctx, set.id)).has(row.relationshipId)) {
    individualPersonName = (await namesOf(ctx, [row.personId])).get(row.personId) ?? null;
  }
  return {
    ...runView(row),
    legalEntityName: entity.displayName,
    payScheduleName: schedule.name,
    runKindLabelKey: kind?.labelKey ?? null,
    individualPersonName,
    set: summary,
    entries: entries.length,
  };
});

// ---------------------------------------------------------------------------------------------
// Inputs, by person, through the access module

interface LineRow {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly elementId: Id;
  readonly source: string;
  readonly quantity: string | null;
  readonly unit: string | null;
  readonly segmentFrom: LocalDate | null;
  readonly segmentTo: LocalDate | null;
  readonly valueAmount: string | null;
  readonly valueCurrency: string | null;
  readonly referenceAmount: string | null;
  readonly referenceCurrency: string | null;
  readonly referenceUnit: string | null;
  readonly derivation: Readonly<Record<string, unknown>>;
  readonly entryId: Id | null;
  readonly originPeriod: string | null;
}

export interface InputLineView {
  readonly id: Id;
  readonly elementId: Id;
  readonly elementCode: string;
  readonly elementLabelKey: string | null;
  readonly elementNames: Readonly<Record<string, string>>;
  readonly source: string;
  readonly quantity: string | null;
  readonly unit: string | null;
  readonly from: LocalDate | null;
  readonly to: LocalDate | null;
  /**
   * The money fields are `payroll_financial`: absent when the viewer's Grant does not carry the
   * class (listed in `hidden`). `amount` is `null` when Huvela did not value the line; the
   * reference is the contractual rate a segment refers to, never a prorated amount.
   */
  readonly amount?: string | null;
  readonly currency?: string | null;
  readonly referenceAmount?: string | null;
  readonly referenceUnit?: string | null;
  /** `entered`, `computed` or `fact`. */
  readonly derivationKind?: string;
  readonly entryId: Id | null;
  readonly originPeriod: string | null;
}

export interface InputPersonView {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly personName: string;
  readonly lines: readonly InputLineView[];
}

export interface InputSetView {
  readonly runId: Id;
  readonly setId: Id | null;
  readonly setState: string | null;
  readonly people: readonly InputPersonView[];
  /** People of the set outside the viewer's access, counted only. */
  readonly outsideAccess: number;
  readonly hidden: readonly string[];
}

async function readLines(ctx: OperationContext, setId: Id, where: SQL | null): Promise<ProjectedRow<LineRow>[]> {
  return readWithAccess<LineRow>(ctx, {
    capability: 'huvela.payroll.view',
    subjectKind: payrollInputLineKind,
    subject: { person: payrollInputLine.personId, relationship: payrollInputLine.relationshipId, legalEntity: payrollInputLine.legalEntityId },
    tables: [payrollInputLine],
    query: ({ where: access, select }) => ctx.tx.select({
      id: payrollInputLine.id,
      relationshipId: payrollInputLine.relationshipId,
      personId: payrollInputLine.personId,
      elementId: payrollInputLine.elementId,
      source: payrollInputLine.source,
      quantity: payrollInputLine.quantity,
      unit: payrollInputLine.unit,
      segmentFrom: payrollInputLine.segmentFrom,
      segmentTo: payrollInputLine.segmentTo,
      valueAmount: payrollInputLine.valueAmount,
      valueCurrency: payrollInputLine.valueCurrency,
      referenceAmount: payrollInputLine.referenceAmount,
      referenceCurrency: payrollInputLine.referenceCurrency,
      referenceUnit: payrollInputLine.referenceUnit,
      derivation: payrollInputLine.derivation,
      entryId: payrollInputLine.entryId,
      originPeriod: payrollInputLine.originPeriod,
      ...select,
    })
      .from(payrollInputLine)
      .where(and(eq(payrollInputLine.organizationId, ctx.organization.id), eq(payrollInputLine.setId, setId), ...(where ? [where] : []), access))
      .orderBy(asc(payrollInputLine.relationshipId), asc(payrollInputLine.elementId), asc(payrollInputLine.segmentFrom)) as unknown as Promise<readonly LineRow[]>,
  });
}

async function peopleOf(ctx: OperationContext, setId: Id, where: SQL | null): Promise<{ people: InputPersonView[]; hidden: string[] }> {
  const rows = await readLines(ctx, setId, where);
  const elements = new Map((await payElements(ctx, { includeArchived: true })).map(element => [element.id, element]));
  const names = await namesOf(ctx, rows.flatMap(row => (row.personId ? [row.personId] : [])));
  const hidden = new Set<string>();
  const people = new Map<Id, InputPersonView & { lines: InputLineView[] }>();
  for (const row of rows) {
    for (const field of row.accessHidden) hidden.add(field);
    if (!row.relationshipId || !row.personId || !row.elementId) continue;
    const element = elements.get(row.elementId);
    const person = people.get(row.relationshipId) ?? { relationshipId: row.relationshipId, personId: row.personId, personName: names.get(row.personId) ?? '', lines: [] };
    const hiddenHere = new Set(row.accessHidden);
    const shown = (field: keyof LineRow) => !hiddenHere.has(field);
    person.lines.push({
      id: row.id,
      elementId: row.elementId,
      elementCode: element?.code ?? '',
      elementLabelKey: element?.labelKey ?? null,
      elementNames: element?.names ?? {},
      source: row.source ?? '',
      quantity: row.quantity ?? null,
      unit: row.unit ?? null,
      from: row.segmentFrom ?? null,
      to: row.segmentTo ?? null,
      ...(shown('valueAmount') ? { amount: row.valueAmount ?? null } : {}),
      ...(shown('valueCurrency') ? { currency: row.valueCurrency ?? null } : {}),
      ...(shown('referenceAmount') ? { referenceAmount: row.referenceAmount ?? null } : {}),
      ...(shown('referenceUnit') ? { referenceUnit: row.referenceUnit ?? null } : {}),
      ...(shown('derivation') && row.derivation && typeof row.derivation.kind === 'string' ? { derivationKind: row.derivation.kind } : {}),
      entryId: row.entryId ?? null,
      originPeriod: row.originPeriod ?? null,
    });
    people.set(row.relationshipId, person);
  }
  return { people: [...people.values()].sort((a, b) => a.personName.localeCompare(b.personName)), hidden: [...hidden] };
}

/** The Input Lines of a run's current set, by person, for the people the viewer reaches. */
export const inputSet = defineQuery('payroll.inputSet', async (ctx, input: { runId: Id }): Promise<InputSetView> => {
  const run = await findRun(ctx, input.runId);
  const set = await currentSet(ctx, run);
  if (!set) return { runId: run.id, setId: null, setState: null, people: [], outsideAccess: 0, hidden: [] };
  const { people, hidden } = await peopleOf(ctx, set.id, null);
  const everyone = await ctx.tx.selectDistinct({ relationshipId: payrollInputFact.relationshipId, personId: payrollInputFact.personId }).from(payrollInputFact)
    .where(and(eq(payrollInputFact.organizationId, ctx.organization.id), eq(payrollInputFact.setId, set.id)));
  const reachable = await reachableIn(ctx, set.id);
  // Someone the viewer reaches whose facts mapped to no line is shown with no lines, never left out.
  const listed = new Set(people.map(item => item.relationshipId));
  const without = everyone.filter(item => reachable.has(item.relationshipId) && !listed.has(item.relationshipId));
  const names = await namesOf(ctx, without.map(item => item.personId));
  const all = [...people, ...without.map(item => ({ relationshipId: item.relationshipId, personId: item.personId, personName: names.get(item.personId) ?? '', lines: [] }))]
    .sort((a, b) => a.personName.localeCompare(b.personName));
  return { runId: run.id, setId: set.id, setState: set.state, people: all, outsideAccess: Math.max(0, everyone.length - reachable.size), hidden };
});

export interface RunPersonView {
  readonly runId: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly personName: string;
  readonly lines: readonly InputLineView[];
  readonly facts: readonly { readonly id: Id; readonly source: string; readonly factType: string; readonly qualifier: string; readonly quantity: string | null; readonly unit: string | null; readonly from: LocalDate | null; readonly to: LocalDate | null }[];
  /** The lines of the same person in the previous run of the schedule and kind, for comparison. */
  readonly previous: { readonly runId: Id; readonly periodKey: string; readonly lines: readonly InputLineView[] } | null;
  readonly entries: readonly { readonly id: Id; readonly elementId: Id; readonly quantity: string | null; readonly amount: string | null; readonly note: string | null; readonly createdBy: string }[];
  readonly hidden: readonly string[];
}

/** One person in a run: facts sent, lines, entries, and the previous period's lines. Not found outside the viewer's access. */
export const runPerson = defineQuery('payroll.runPerson', async (ctx, input: { runId: Id; relationshipId: Id }): Promise<RunPersonView> => {
  const run = await findRun(ctx, input.runId);
  const set = await currentSet(ctx, run);
  if (!set) throw notFound('employment_relationship');
  const mine = await peopleOf(ctx, set.id, eq(payrollInputLine.relationshipId, input.relationshipId));
  const reachable = await reachableIn(ctx, set.id);
  if (!reachable.has(input.relationshipId)) throw notFound('employment_relationship');
  const factRows = await readWithAccess<{ id: Id; source: string; factType: string; qualifier: string; quantity: string | null; unit: string | null; segmentFrom: LocalDate | null; segmentTo: LocalDate | null; personId: Id }>(ctx, {
    capability: 'huvela.payroll.view',
    subjectKind: payrollInputFactKind,
    subject: { person: payrollInputFact.personId, relationship: payrollInputFact.relationshipId, legalEntity: payrollInputFact.legalEntityId },
    tables: [payrollInputFact],
    query: ({ where, select }) => ctx.tx.select({
      id: payrollInputFact.id,
      source: payrollInputFact.source,
      factType: payrollInputFact.factType,
      qualifier: payrollInputFact.qualifier,
      quantity: payrollInputFact.quantity,
      unit: payrollInputFact.unit,
      segmentFrom: payrollInputFact.segmentFrom,
      segmentTo: payrollInputFact.segmentTo,
      personId: payrollInputFact.personId,
      ...select,
    })
      .from(payrollInputFact)
      .where(and(eq(payrollInputFact.organizationId, ctx.organization.id), eq(payrollInputFact.setId, set.id), eq(payrollInputFact.relationshipId, input.relationshipId), where))
      .orderBy(asc(payrollInputFact.source), asc(payrollInputFact.factType)) as unknown as Promise<readonly { id: Id; source: string; factType: string; qualifier: string; quantity: string | null; unit: string | null; segmentFrom: LocalDate | null; segmentTo: LocalDate | null; personId: Id }[]>,
  });
  const personId = factRows[0]?.personId ?? mine.people[0]?.personId;
  if (!personId) throw notFound('employment_relationship');
  const [previousRun] = await ctx.tx.select().from(payrollRun)
    .where(and(
      eq(payrollRun.organizationId, ctx.organization.id),
      eq(payrollRun.payScheduleId, run.payScheduleId),
      eq(payrollRun.runKind, run.runKind),
      inArray(payrollRun.state, ['approved', 'handed_off', 'result_received', 'result_accepted', 'closed']),
      lte(payrollRun.periodTo, LocalDate.addDays(run.periodFrom, -1)),
    ))
    .orderBy(desc(payrollRun.periodFrom))
    .limit(1);
  let previous: RunPersonView['previous'] = null;
  if (previousRun) {
    const frozen = await latestSet(ctx, previousRun.id, ['frozen']);
    if (frozen) {
      const lines = await peopleOf(ctx, frozen.id, eq(payrollInputLine.relationshipId, input.relationshipId));
      previous = { runId: previousRun.id, periodKey: previousRun.periodKey, lines: lines.people[0]?.lines ?? [] };
    }
  }
  const entryRows = await readWithAccess<{ id: Id; elementId: Id; quantity: string | null; valueAmount: string | null; note: string | null; createdBy: string }>(ctx, {
    capability: 'huvela.payroll.view',
    subjectKind: payrollEntryKind,
    subject: { person: payrollEntry.personId, relationship: payrollEntry.relationshipId, legalEntity: payrollEntry.legalEntityId },
    tables: [payrollEntry],
    query: ({ where, select }) => ctx.tx.select({
      id: payrollEntry.id,
      elementId: payrollEntry.elementId,
      quantity: payrollEntry.quantity,
      valueAmount: payrollEntry.valueAmount,
      note: payrollEntry.note,
      createdBy: payrollEntry.createdBy,
      ...select,
    })
      .from(payrollEntry)
      .where(and(eq(payrollEntry.organizationId, ctx.organization.id), eq(payrollEntry.runId, run.id), eq(payrollEntry.relationshipId, input.relationshipId), isNull(payrollEntry.removedAt), where)) as unknown as Promise<readonly { id: Id; elementId: Id; quantity: string | null; valueAmount: string | null; note: string | null; createdBy: string }[]>,
  });
  return {
    runId: run.id,
    relationshipId: input.relationshipId,
    personId,
    personName: (await namesOf(ctx, [personId])).get(personId) ?? '',
    lines: mine.people[0]?.lines ?? [],
    facts: factRows.map(row => ({ id: row.id, source: row.source ?? '', factType: row.factType ?? '', qualifier: row.qualifier ?? '', quantity: row.quantity ?? null, unit: row.unit ?? null, from: row.segmentFrom ?? null, to: row.segmentTo ?? null })),
    previous,
    entries: entryRows.map(row => ({ id: row.id, elementId: row.elementId ?? ('' as Id), quantity: row.quantity ?? null, amount: row.valueAmount ?? null, note: row.note ?? null, createdBy: row.createdBy ?? '' })),
    hidden: mine.hidden,
  };
});
