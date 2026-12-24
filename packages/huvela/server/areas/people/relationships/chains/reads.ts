/**
 * What the screens read about chains and ends, through the access module with the relationship as
 * the subject (ADR 0014 item 7):
 *
 * - `chainOf`: a Person's relationships the viewer may see, oldest first, each a chapter with its
 *   predecessor, its successor, its recognised service and its end (applied, pending or returned),
 *   with the actions that apply. A predecessor outside the viewer's population is not revealed: the
 *   chapter then says nothing about having one.
 * - `formerWorkers`: among some Persons, those whose every relationship the viewer sees has ended,
 *   for rehire detection on the new-person and draft steps.
 * - `leavingReports`: the viewer's own reports whose last day is ahead, for the manager's Home card.
 * - `endingOptions`: the termination reasons a Legal Entity offers.
 * - `endedOn`: the SQL predicate lists use to mark (never hide) ended relationships.
 */
import { type SQL, and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { linkedPersonOf } from '../../../../kernel/access';
import { catalogItems } from '../../../../kernel/catalog';
import { HuvelaError } from '../../../../kernel/errors';
import { type OperationContext, defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { people } from '../../../../kernel/people-port';
import { getLegalEntity } from '../../../../kernel/structure';
import { LocalDate } from '../../../../kernel/time';
import { readAboutRelationships } from '../core/access';
import { movementReason } from '../core/catalogs';
import type { MovementState } from '../core/domain/movement-types';
import type { RecordState } from '../core/domain/status';
import type { RelationshipKind } from '../core/domain/traits';
import { relationshipToday } from '../core/kinds';
import { activeOn } from '../core/reads';
import { type SuccessionKind, peopleMovement, peopleRelationship } from '../core/schema';
import { cancellationIssue, isFormerWorker, isLeaving, lastDayOf, reinstatementIssue } from './domain/chains';
import { ENDING_TYPES, terminationReasonCodes } from './ending';
import { LEAVING_HORIZON_DAYS } from './keys';

/** A relationship row as the access module projected it: employment fields are absent without `employment`. */
interface RawRow {
  readonly id: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly kind?: RelationshipKind;
  readonly recordState?: RecordState;
  readonly registrationNumber?: string | null;
  readonly startDate?: LocalDate;
  readonly endDate?: LocalDate | null;
  readonly predecessorRelationshipId?: Id | null;
  readonly externalPredecessor?: string | null;
  readonly successionKind?: SuccessionKind | null;
  readonly recognisedServiceFrom?: LocalDate | null;
  readonly version: number;
}

const COLUMNS = {
  id: peopleRelationship.id,
  personId: peopleRelationship.personId,
  legalEntityId: peopleRelationship.legalEntityId,
  kind: peopleRelationship.kind,
  recordState: peopleRelationship.recordState,
  registrationNumber: peopleRelationship.registrationNumber,
  startDate: peopleRelationship.startDate,
  endDate: peopleRelationship.endDate,
  predecessorRelationshipId: peopleRelationship.predecessorRelationshipId,
  externalPredecessor: peopleRelationship.externalPredecessor,
  successionKind: peopleRelationship.successionKind,
  recognisedServiceFrom: peopleRelationship.recognisedServiceFrom,
  version: peopleRelationship.version,
};

/** The relationships of some Persons the viewer may see, projected by the rule that reaches each. */
async function visibleRows(ctx: OperationContext, personIds: readonly Id[]): Promise<RawRow[]> {
  if (personIds.length === 0) return [];
  return readAboutRelationships<RawRow>(ctx, {
    capability: 'huvela.people.view',
    tables: peopleRelationship,
    describe: personIds.length === 1 ? { personId: personIds[0]! } : { list: 'relationship_chains' },
    query: ({ where, select }) => ctx.tx.select({ ...COLUMNS, ...select }).from(peopleRelationship)
      .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), inArray(peopleRelationship.personId, [...personIds]), where))
      .orderBy(asc(peopleRelationship.startDate), asc(peopleRelationship.id)) as unknown as Promise<RawRow[]>,
  }) as Promise<RawRow[]>;
}

/** Rows with their employment facts (the viewer reads `employment` for them). */
type EmploymentRow = RawRow & Required<Pick<RawRow, 'kind' | 'recordState' | 'startDate'>>;
const hasEmployment = (row: RawRow): row is EmploymentRow => row.kind !== undefined && row.recordState !== undefined && row.startDate !== undefined;

/** The predicate lists use to mark ended relationships: confirmed, and the last day is before `date`. Ended relationships stay in HR populations. */
export function endedOn(ctx: OperationContext, input: { date: LocalDate; column: AnyPgColumn }): SQL {
  return sql`exists (select 1 from ${peopleRelationship} as "ended_on"
    where "ended_on"."organization_id" = ${ctx.organization.id} and "ended_on"."id" = ${input.column}
      and "ended_on"."record_state" = 'confirmed' and "ended_on"."end_date" is not null and "ended_on"."end_date" < ${input.date})`;
}

// ---------------------------------------------------------------------------------------------
// the chain of a Person

/** A termination or reinstatement of a chapter. */
export interface EndingEntry {
  readonly movementId: Id;
  readonly type: (typeof ENDING_TYPES)[number];
  readonly state: MovementState;
  /** A termination's last day worked; `null` for a reinstatement. */
  readonly lastDay: LocalDate | null;
  readonly effectiveDate: LocalDate;
  readonly reasonCode: string | null;
  readonly approvalCaseId: Id | null;
  /** Part of a transfer between Legal Entities: withdrawn as a whole. */
  readonly transfer: boolean;
  /** The Movement's version, for the engine's withdraw, submit and cancel (`If-Match`). */
  readonly version: number;
}

export interface ChainChapter {
  readonly relationshipId: Id;
  readonly legalEntity: { readonly id: Id; readonly name: string; readonly country: string };
  readonly kind: RelationshipKind;
  readonly recordState: RecordState;
  readonly registrationNumber: string | null;
  readonly start: LocalDate;
  /** The last day (inclusive), applied; a future one is still ahead. */
  readonly end: LocalDate | null;
  /** The predecessor the viewer may see, or one outside Huvela; `null` otherwise. */
  readonly predecessor: { readonly relationshipId: Id | null; readonly external: string | null; readonly successionKind: SuccessionKind } | null;
  /** The successor the viewer may see. */
  readonly successor: { readonly relationshipId: Id; readonly successionKind: SuccessionKind; readonly recordState: RecordState } | null;
  readonly recognisedServiceFrom: LocalDate | null;
  /** The termination in force or waiting, and a reinstatement waiting, newest first. */
  readonly endings: readonly EndingEntry[];
  /**
   * What the viewer may do today. A Movement action names the termination or reinstatement it acts
   * on, through the Movement engine's routes: `cancelTermination` (an applied one whose last day
   * has not passed), `withdraw` (one not settled; for a transfer, the whole transfer), `resubmit`
   * (one its approver returned).
   */
  readonly actions: {
    readonly terminate: boolean;
    readonly cancelTermination: Id | null;
    readonly reinstate: boolean;
    readonly withdraw: Id | null;
    readonly withdrawTransfer: Id | null;
    readonly resubmit: Id | null;
    readonly succeed: boolean;
    readonly transfer: boolean;
    readonly correctChain: boolean;
  };
  readonly version: number;
}

export interface ChainView {
  readonly personId: Id;
  readonly today: LocalDate;
  readonly chapters: readonly ChainChapter[];
  /** Every relationship the viewer sees has ended: a new one is a rehire. */
  readonly formerWorker: boolean;
}

async function endingsOf(ctx: OperationContext, relationshipIds: readonly Id[]) {
  if (relationshipIds.length === 0) return [];
  return ctx.tx.select().from(peopleMovement)
    .where(and(
      eq(peopleMovement.organizationId, ctx.organization.id),
      inArray(peopleMovement.relationshipId, [...relationshipIds]),
      inArray(peopleMovement.type, [...ENDING_TYPES]),
      inArray(peopleMovement.state, ['draft', 'pending', 'stale', 'applied', 'cancelled']),
    ));
}

/**
 * A Person's chain as the Employment tab shows it: each relationship the viewer may see is a
 * chapter, with what precedes and follows it (only as far as the viewer's population reaches), the
 * recognised service, its end and the actions that apply today.
 */
export const chainOf = defineQuery('people.chainOf', async (ctx, input: { personId: Id }): Promise<ChainView> => {
  const today = relationshipToday(ctx);
  const rows = (await visibleRows(ctx, [input.personId])).filter(hasEmployment);
  const visible = new Map(rows.map(row => [row.id, row]));
  const movements = await endingsOf(ctx, rows.map(row => row.id));
  // Ending a relationship is a Movement (`huvela.movements.manage`); drafting a successor is a relationship (`huvela.people.manage`).
  const mayEnd = ctx.can('huvela.movements.manage');
  const manage = ctx.can('huvela.people.manage');
  const entities = new Map<Id, { id: Id; name: string; country: string }>();
  for (const row of rows) {
    if (entities.has(row.legalEntityId)) continue;
    const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
    entities.set(row.legalEntityId, { id: entity.id, name: entity.displayName, country: entity.country });
  }
  const chapters = rows.map((row): ChainChapter => {
    const end = row.endDate ?? null;
    const transferSuccessor = rows.find(item => item.predecessorRelationshipId === row.id && item.successionKind === 'group_transfer' && item.recordState === 'draft');
    const entries: EndingEntry[] = movements
      .filter(movement => movement.relationshipId === row.id && (movement.state !== 'cancelled' || movement.type === 'termination'))
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
      .map(movement => ({
        movementId: movement.id,
        type: movement.type as EndingEntry['type'],
        state: movement.state,
        lastDay: movement.type === 'termination' ? lastDayOf(movement.effectiveDate) : null,
        effectiveDate: movement.effectiveDate,
        reasonCode: movement.reasonCode,
        approvalCaseId: movement.approvalCaseId,
        transfer: movement.type === 'termination' && transferSuccessor !== undefined && movement.state !== 'applied' && movement.state !== 'cancelled',
        version: movement.version,
      }));
    const open = entries.find(entry => entry.state === 'pending' || entry.state === 'draft' || entry.state === 'stale') ?? null;
    const applied = entries.find(entry => entry.type === 'termination' && entry.state === 'applied' && end !== null && entry.lastDay === end) ?? null;
    const predecessorVisible = row.predecessorRelationshipId ? visible.has(row.predecessorRelationshipId) : false;
    const predecessor = row.successionKind && (predecessorVisible || row.externalPredecessor)
      ? { relationshipId: predecessorVisible ? row.predecessorRelationshipId! : null, external: row.externalPredecessor ?? null, successionKind: row.successionKind }
      : null;
    const next = rows.find(item => item.predecessorRelationshipId === row.id && item.recordState !== 'cancelled');
    const confirmed = row.recordState === 'confirmed';
    const started = LocalDate.compare(row.startDate, today) <= 0;
    return {
      relationshipId: row.id,
      legalEntity: entities.get(row.legalEntityId)!,
      kind: row.kind,
      recordState: row.recordState,
      registrationNumber: row.registrationNumber ?? null,
      start: row.startDate,
      end,
      predecessor,
      successor: next && next.successionKind ? { relationshipId: next.id, successionKind: next.successionKind, recordState: next.recordState } : null,
      // The recognised service is the successor's own fact; it is not hidden with its predecessor.
      recognisedServiceFrom: row.recognisedServiceFrom ?? null,
      endings: entries,
      actions: {
        terminate: mayEnd && confirmed && started && end === null && open === null,
        cancelTermination: mayEnd && applied && next === undefined && cancellationIssue(applied.effectiveDate, today) === null ? applied.movementId : null,
        reinstate: mayEnd && open === null && reinstatementIssue({ recordState: row.recordState, start: row.startDate, end }, today) === null && next === undefined,
        withdraw: mayEnd && open && !open.transfer ? open.movementId : null,
        withdrawTransfer: mayEnd && open && open.transfer ? open.movementId : null,
        resubmit: mayEnd && open && open.state === 'draft' && !open.transfer ? open.movementId : null,
        succeed: manage && confirmed && end !== null && next === undefined,
        transfer: mayEnd && manage && confirmed && started && end === null && open === null,
        correctChain: manage && row.recordState !== 'cancelled',
      },
      version: row.version,
    };
  });
  const formerWorker = isFormerWorker(rows.map(row => ({ recordState: row.recordState, start: row.startDate, end: row.endDate ?? null })), today);
  return { personId: input.personId, today, chapters, formerWorker };
});

// ---------------------------------------------------------------------------------------------
// rehire detection

export interface FormerWorker {
  readonly personId: Id;
  /** The latest relationship that ended, as the viewer sees it. */
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
  readonly kind: RelationshipKind;
  readonly end: LocalDate;
}

/**
 * Among some Persons (the duplicate candidates of the new-person step, the Person a draft is for),
 * those whose every relationship the viewer sees has ended: a new relationship for them is a rehire
 * of the same Person, never a new Person.
 */
export const formerWorkers = defineQuery('people.formerWorkers', async (ctx, input: { personIds: readonly Id[] }): Promise<readonly FormerWorker[]> => {
  const today = relationshipToday(ctx);
  const ids = [...new Set(input.personIds)].slice(0, 50);
  const rows = (await visibleRows(ctx, ids)).filter(hasEmployment);
  const out: FormerWorker[] = [];
  for (const personId of ids) {
    const own = rows.filter(row => row.personId === personId);
    if (!isFormerWorker(own.map(row => ({ recordState: row.recordState, start: row.startDate, end: row.endDate ?? null })), today)) continue;
    const latest = own.filter(row => row.recordState === 'confirmed').sort((a, b) => ((a.endDate ?? '') < (b.endDate ?? '') ? 1 : -1))[0];
    if (latest?.endDate) out.push({ personId, relationshipId: latest.id, legalEntityId: latest.legalEntityId, kind: latest.kind, end: latest.endDate });
  }
  return out;
});

// ---------------------------------------------------------------------------------------------
// leaving reports

export interface LeavingReport {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly name: string;
  readonly lastDay: LocalDate;
}

/**
 * The viewer's direct reports whose last day is today or within the next sixty days: what a
 * manager sees on Home ("leaving your team"). The manager's own reports only, through the people
 * port's reporting graph; nothing about the reason.
 */
export const leavingReports = defineQuery('people.leavingReports', async (ctx, _input: Record<string, never>): Promise<readonly LeavingReport[]> => {
  const personId = await linkedPersonOf(ctx);
  if (!personId) return [];
  const today = relationshipToday(ctx);
  const own = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.personId, personId), activeOn(ctx, { date: today, column: peopleRelationship.id })));
  const reportIds = new Set<Id>();
  try {
    for (const manager of own) {
      for (const id of await people(ctx).reports(ctx, { managerRelationshipId: manager.id, on: today, depth: 1 })) reportIds.add(id);
    }
  }
  catch (error) {
    // The reporting graph is the management group's; until it answers, nobody is listed.
    if (error instanceof HuvelaError && error.code === 'unsupported') return [];
    throw error;
  }
  if (reportIds.size === 0) return [];
  const rows = await ctx.tx.select({ id: peopleRelationship.id, personId: peopleRelationship.personId, endDate: peopleRelationship.endDate }).from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), inArray(peopleRelationship.id, [...reportIds]), eq(peopleRelationship.recordState, 'confirmed')));
  const leaving = rows.filter(row => isLeaving(row.endDate, today, LEAVING_HORIZON_DAYS));
  if (leaving.length === 0) return [];
  const names = await people(ctx).displayNames(ctx, { personIds: leaving.map(row => row.personId), purpose: 'everyday' });
  return leaving
    .map(row => ({ relationshipId: row.id, personId: row.personId, name: names.get(row.personId) ?? '', lastDay: row.endDate! }))
    .sort((a, b) => LocalDate.compare(a.lastDay, b.lastDay));
});

// ---------------------------------------------------------------------------------------------
// options

export interface EndingOptions {
  readonly reasons: readonly { readonly code: string; readonly labelKey: string | null; readonly labels: Readonly<Record<string, string>> }[];
}

/** The termination reasons a Legal Entity offers on a date (the Catalog's termination items and the Organization's own). */
export const endingOptions = defineQuery('people.endingOptions', async (ctx, input: { legalEntityId: Id; on?: LocalDate }): Promise<EndingOptions> => {
  const on = input.on ? LocalDate.parse(input.on) : relationshipToday(ctx);
  const codes = new Set(await terminationReasonCodes(ctx, input.legalEntityId, on));
  const offered = await catalogItems(ctx, { kind: movementReason.key, on, legalEntityId: input.legalEntityId });
  return {
    reasons: offered.items.filter(item => codes.has(item.code)).map(item => ({ code: item.code, labelKey: item.labelKey, labels: item.labels as Readonly<Record<string, string>> })),
  };
});
