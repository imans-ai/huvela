/**
 * Reads of the register.
 *
 * - `worklist`: obligations by due date with filters by Legal Entity, Agenda Family, state,
 *   urgency, kind and due window; urgency is computed for today. Obligations about a person come
 *   through the access module (outside the viewer's population they are neither returned nor
 *   counted; a field whose class the rule lacks is hidden); those about a Legal Entity or a run
 *   need the Host Permission only.
 * - `obligation`: one Obligation with its due-date explanation and its attempts, for its page.
 * - `obligationsFor`: a Person's obligations, live and closed (for the Person Record).
 */
import { type SQL, and, asc, eq, getTableColumns, gte, inArray, isNotNull, isNull, lte } from 'drizzle-orm';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { type Instant, LocalDate } from '../../../kernel/time';
import { counterpartyLabelKey, definitionLabelKey } from '../definitions/domain/definitions';
import { obligationsDefinition } from '../definitions/schema';
import { readAboutPeople } from './access';
import { type CompletionEvidence, type Deliverer, type EvidenceLevel, LIVE_STATES, type ObligationState, type Urgency, urgencyOf } from './domain/obligation';
import { notFound } from './errors';
import { OBLIGATIONS_VIEW, obligationsToday, requirePermission } from './kinds';
import { type DueExplanation, obligationsAttempt, obligationsObligation } from './schema';

type ObligationRow = typeof obligationsObligation.$inferSelect;

/** One row of the worklist. */
export interface ObligationRowView {
  readonly id: Id;
  readonly definitionCode: string;
  readonly definitionSource: 'pack' | 'organization';
  /** The copy key of a pack definition's name; `null` for the Organization's, whose `name` is its own text. */
  readonly labelKey: string | null;
  readonly name: string | null;
  readonly kind: 'duty' | 'filing';
  readonly family: string;
  readonly counterparty: string;
  /** The copy key of a pack definition's counterparty; `null` for the Organization's, whose `counterparty` is its own text. */
  readonly counterpartyKey: string | null;
  readonly eventType: string | null;
  readonly filingFamily: string | null;
  readonly legalEntityId: Id;
  readonly personId: Id | null;
  readonly relationshipId: Id | null;
  /** The Person's everyday name, when the viewer reaches it. */
  readonly personName: string | null;
  /** `null` also when the viewer's rule hides it (see `hidden`). */
  readonly factDate: LocalDate | null;
  readonly periodReference: string | null;
  readonly params: Readonly<Record<string, string | number>>;
  readonly dueOn: LocalDate;
  readonly leadDays: number;
  readonly urgency: Urgency;
  readonly state: ObligationState;
  readonly deliverer: Deliverer;
  readonly completion: CompletionEvidence;
  readonly waivable: boolean;
  /** The strongest evidence recorded so far; `null` before any attempt. */
  readonly evidence: EvidenceLevel | null;
  readonly deliveredOn: LocalDate | null;
  readonly daysLate: number | null;
  readonly decisionNeeded: boolean;
  readonly closedReason: string | null;
  /** The due date was computed past a dataset's coverage, or the calendar could not answer. */
  readonly stale: boolean;
  /** Fields the viewer's rule does not cover. */
  readonly hidden: readonly string[];
  readonly version: number;
}

export interface WorklistQuery {
  readonly legalEntityIds?: readonly Id[] | null;
  readonly families?: readonly string[] | null;
  readonly states?: readonly ObligationState[] | null;
  readonly urgency?: Urgency | null;
  readonly kind?: 'duty' | 'filing' | null;
  readonly dueFrom?: LocalDate | null;
  readonly dueTo?: LocalDate | null;
  /** Live ones only (open, delivered, returned) unless states are asked or this is set. */
  readonly includeClosed?: boolean | null;
}

type Projected = Partial<ObligationRow> & { readonly id: Id; readonly accessHidden: readonly string[] };

/** The filters as SQL. */
function conditionsOf(ctx: OperationContext, input: WorklistQuery & { personId?: Id | null; id?: Id | null }): SQL[] {
  const parts: SQL[] = [eq(obligationsObligation.organizationId, ctx.organization.id)];
  if (input.id) parts.push(eq(obligationsObligation.id, input.id));
  if (input.legalEntityIds && input.legalEntityIds.length > 0) parts.push(inArray(obligationsObligation.legalEntityId, [...input.legalEntityIds]));
  if (input.families && input.families.length > 0) parts.push(inArray(obligationsObligation.family, [...input.families]));
  if (input.states && input.states.length > 0) parts.push(inArray(obligationsObligation.state, [...input.states]));
  else if (!input.includeClosed) parts.push(inArray(obligationsObligation.state, [...LIVE_STATES]));
  if (input.kind) parts.push(eq(obligationsObligation.kind, input.kind));
  if (input.dueFrom) parts.push(gte(obligationsObligation.dueOn, LocalDate.parse(input.dueFrom)));
  if (input.dueTo) parts.push(lte(obligationsObligation.dueOn, LocalDate.parse(input.dueTo)));
  if (input.personId) parts.push(eq(obligationsObligation.personId, input.personId));
  return parts;
}

/** The rows the viewer may see: those about no one (Permission) and those about a person (access module). */
async function visibleRows(ctx: OperationContext, input: WorklistQuery & { personId?: Id | null; id?: Id | null }): Promise<Projected[]> {
  requirePermission(ctx, OBLIGATIONS_VIEW);
  const conditions = conditionsOf(ctx, input);
  const organizational: Projected[] = input.personId
    ? []
    : (await ctx.tx.select().from(obligationsObligation).where(and(...conditions, isNull(obligationsObligation.personId))))
        .map(row => ({ ...row, accessHidden: [] }));
  const personal = await readAboutPeople<ObligationRow>(ctx, {
    capability: OBLIGATIONS_VIEW,
    ...(input.personId ? { describe: { personId: input.personId } } : {}),
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(obligationsObligation), ...select })
      .from(obligationsObligation)
      .where(and(...conditions, isNotNull(obligationsObligation.personId), where)) as unknown as Promise<readonly ObligationRow[]>,
  });
  return [...organizational, ...personal];
}

async function namesOf(ctx: OperationContext, personIds: readonly Id[]): Promise<ReadonlyMap<Id, string>> {
  if (personIds.length === 0) return new Map();
  try {
    return await people(ctx).displayNames(ctx, { personIds: [...new Set(personIds)], purpose: 'everyday' });
  }
  catch (error) {
    if (HuvelaError.is(error, 'unsupported')) return new Map();
    throw error;
  }
}

async function organizationNames(ctx: OperationContext, codes: readonly string[]): Promise<ReadonlyMap<string, string>> {
  const wanted = [...new Set(codes.filter(code => definitionLabelKey(code) === null))];
  if (wanted.length === 0) return new Map();
  const rows = await ctx.tx.select({ code: obligationsDefinition.code, name: obligationsDefinition.name }).from(obligationsDefinition)
    .where(and(eq(obligationsDefinition.organizationId, ctx.organization.id), inArray(obligationsDefinition.code, wanted)));
  return new Map(rows.map(row => [row.code, row.name]));
}

const LEVEL_RANK: Readonly<Record<EvidenceLevel, number>> = { claimed: 0, document: 1, receipt: 2 };

async function evidenceOf(ctx: OperationContext, ids: readonly Id[]): Promise<ReadonlyMap<Id, EvidenceLevel>> {
  if (ids.length === 0) return new Map();
  const rows = await ctx.tx.select({ obligationId: obligationsAttempt.obligationId, level: obligationsAttempt.level }).from(obligationsAttempt)
    .where(and(eq(obligationsAttempt.organizationId, ctx.organization.id), inArray(obligationsAttempt.obligationId, [...ids])));
  const best = new Map<Id, EvidenceLevel>();
  for (const row of rows) {
    const current = best.get(row.obligationId);
    if (!current || LEVEL_RANK[row.level] > LEVEL_RANK[current]) best.set(row.obligationId, row.level);
  }
  return best;
}

async function viewsOf(ctx: OperationContext, rows: readonly Projected[]): Promise<ObligationRowView[]> {
  const today = obligationsToday(ctx);
  const names = await namesOf(ctx, rows.flatMap(row => (row.personId ? [row.personId] : [])));
  const own = await organizationNames(ctx, rows.flatMap(row => (row.definitionCode ? [row.definitionCode] : [])));
  const evidence = await evidenceOf(ctx, rows.map(row => row.id));
  return rows.flatMap((row): ObligationRowView[] => {
    if (!row.dueOn || !row.state || !row.legalEntityId || !row.definitionCode || !row.kind || !row.family || !row.definitionSource) return [];
    const labelKey = row.definitionSource === 'pack' ? definitionLabelKey(row.definitionCode) : null;
    return [{
      id: row.id,
      definitionCode: row.definitionCode,
      definitionSource: row.definitionSource,
      labelKey,
      name: labelKey ? null : own.get(row.definitionCode) ?? row.definitionCode,
      kind: row.kind,
      family: row.family,
      counterparty: row.counterparty ?? '',
      counterpartyKey: labelKey && row.counterparty ? counterpartyLabelKey(row.definitionCode, row.counterparty) : null,
      eventType: row.eventType ?? null,
      filingFamily: row.filingFamily ?? null,
      legalEntityId: row.legalEntityId,
      personId: row.personId ?? null,
      relationshipId: row.relationshipId ?? null,
      personName: row.personId ? names.get(row.personId) ?? null : null,
      factDate: row.factDate ?? null,
      periodReference: row.periodReference ?? null,
      params: row.params ?? {},
      dueOn: row.dueOn,
      leadDays: row.leadDays ?? 0,
      urgency: urgencyOf({ state: row.state, due: row.dueOn, leadDays: row.leadDays ?? 0, today }),
      state: row.state,
      deliverer: row.deliverer ?? 'employer',
      completion: row.completion ?? 'none',
      waivable: row.waivable ?? false,
      evidence: evidence.get(row.id) ?? null,
      deliveredOn: row.deliveredOn ?? null,
      daysLate: row.daysLate ?? null,
      decisionNeeded: row.decisionNeeded ?? false,
      closedReason: row.closedReason ?? null,
      stale: row.dueExplanation?.stale ?? false,
      hidden: row.accessHidden,
      version: row.version ?? 1,
    }];
  });
}

const byDue = (a: ObligationRowView, b: ObligationRowView) => LocalDate.compare(a.dueOn, b.dueOn) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The worklist: obligations by due date, with the filters asked, urgency computed for today. */
export const worklist = defineQuery('obligations.worklist', async (ctx, input: WorklistQuery): Promise<readonly ObligationRowView[]> => {
  const views = await viewsOf(ctx, await visibleRows(ctx, input));
  return views.filter(view => !input.urgency || view.urgency === input.urgency).sort(byDue);
});

/** A Person's obligations, live and closed, latest due first. */
export const obligationsFor = defineQuery('obligations.obligationsFor', async (ctx, input: { personId: Id }): Promise<readonly ObligationRowView[]> => {
  const views = await viewsOf(ctx, await visibleRows(ctx, { personId: input.personId, includeClosed: true }));
  return views.sort((a, b) => byDue(b, a));
});

// ---------------------------------------------------------------------------------------------
// One obligation

export interface AttemptView {
  readonly id: Id;
  readonly level: EvidenceLevel;
  readonly paymentProof: boolean;
  readonly deliveredOn: LocalDate;
  readonly documentId: Id | null;
  readonly receipt: string | null;
  readonly note: string | null;
  readonly onBehalfOf: string | null;
  readonly recordedAt: Instant;
}

export interface ObligationDetail extends ObligationRowView {
  readonly producer: string;
  readonly dueExplanation: DueExplanation | null;
  readonly attempts: readonly AttemptView[];
}

/** One obligation for its page, through the same access as the worklist: out of reach is not found. */
export const obligation = defineQuery('obligations.obligation', async (ctx, input: { id: Id }): Promise<ObligationDetail> => {
  const [row] = await visibleRows(ctx, { id: input.id, includeClosed: true });
  if (!row) throw notFound('obligation');
  const [view] = await viewsOf(ctx, [row]);
  if (!view) throw notFound('obligation');
  const attempts = await ctx.tx.select().from(obligationsAttempt)
    .where(and(eq(obligationsAttempt.organizationId, ctx.organization.id), eq(obligationsAttempt.obligationId, input.id)))
    .orderBy(asc(obligationsAttempt.recordedAt));
  const hidden = row.accessHidden.length > 0;
  return {
    ...view,
    producer: row.producer ?? '',
    dueExplanation: hidden ? null : row.dueExplanation ?? null,
    attempts: attempts.map(item => ({
      id: item.id,
      level: item.level,
      paymentProof: item.paymentProof,
      deliveredOn: item.deliveredOn,
      documentId: item.documentId,
      receipt: item.receipt,
      note: hidden ? null : item.note,
      onBehalfOf: item.onBehalfOf,
      recordedAt: item.recordedAt,
    })),
  };
});
