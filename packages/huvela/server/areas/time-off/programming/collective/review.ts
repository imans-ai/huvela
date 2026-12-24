/**
 * Loading a Collective Absence and reviewing it (ADR 0034): the population with the pack's answer
 * for each member, or a plain shutdown on a pack without `time-off.collective`. Internal to the
 * part: the commands and reads call it, and neither applies access here.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import { capability, packFor, portFor } from '../../../../kernel/country';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { getLegalEntity } from '../../../../kernel/structure';
import { LocalDate } from '../../../../kernel/time';
import { resolveAbsenceType } from '../../types';
import { notFound } from './errors';
import { type Candidate, candidatesOf } from './population';
import { type CollectiveIssue, type CollectiveMemberOutcome, type CollectivePeriod, collectiveAbsencePort } from './ports';
import { type CollectiveRow, type StoredCollectiveReview, timeOffCollectiveAbsence, timeOffCollectivePeriod } from './schema';

const C = timeOffCollectiveAbsence;
const P = timeOffCollectivePeriod;

export interface Loaded {
  readonly row: CollectiveRow;
  readonly periods: readonly CollectivePeriod[];
}

export const whereCollective = (ctx: OperationContext, id: Id) => and(eq(C.organizationId, ctx.organization.id), eq(C.id, id));

/** A Collective Absence with its periods; `lock` takes the row for update. */
export async function loadCollective(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<Loaded> {
  const query = ctx.tx.select().from(C).where(whereCollective(ctx, id));
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('time_off_collective_absence');
  return { row, periods: (await periodsOf(ctx, [id])).get(id) ?? [] };
}

/** The periods of some Collective Absences, in order. */
export async function periodsOf(ctx: OperationContext, ids: readonly Id[]): Promise<ReadonlyMap<Id, readonly CollectivePeriod[]>> {
  const map = new Map<Id, CollectivePeriod[]>();
  if (ids.length === 0) return map;
  const rows = await ctx.tx.select().from(P)
    .where(and(eq(P.organizationId, ctx.organization.id), inArray(P.collectiveAbsenceId, [...ids])))
    .orderBy(asc(P.collectiveAbsenceId), asc(P.sequence));
  for (const row of rows) map.set(row.collectiveAbsenceId, [...(map.get(row.collectiveAbsenceId) ?? []), { startsOn: row.startsOn, endsOn: row.endsOn }]);
  return map;
}

/** One member as reviewed: the pack's answer with its copy keys spelled out. */
export interface ReviewedMember {
  readonly candidate: Candidate;
  readonly outcome: 'include' | 'exclude';
  /** Copy key of why the member is out. */
  readonly reason: string | null;
  readonly proportional: boolean;
  readonly entitledDays: string | null;
  readonly paidLeaveDays: number;
  /** Copy keys. */
  readonly warnings: readonly string[];
}

export type Reviewed
  = | {
    readonly status: 'reviewed';
    readonly members: readonly ReviewedMember[];
    readonly issues: readonly CollectiveIssue[];
    /** The type the days beyond a member's balance go under; `null` on a plain shutdown. */
    readonly paidLeaveTypeCode: string | null;
    readonly stored: StoredCollectiveReview;
    /** No Country Pack review: records only, no statutory check. */
    readonly recordsOnly: boolean;
  }
  | { readonly status: 'stale_dataset'; readonly key: string; readonly coverageUntil: LocalDate };

/** Whether two scopes may reach the same people: the whole Legal Entity, or the same Establishment or unit; scopes of two kinds are taken to. */
function scopesMeet(a: Pick<CollectiveRow, 'scopeKind' | 'scopeIds'>, b: Pick<CollectiveRow, 'scopeKind' | 'scopeIds'>): boolean {
  if (a.scopeKind === 'legal_entity' || b.scopeKind === 'legal_entity' || a.scopeKind !== b.scopeKind) return true;
  return a.scopeIds.some(id => b.scopeIds.includes(id));
}

/**
 * The periods of the Legal Entity's other approved or applied Collective Absences whose scope meets
 * this one's, in the same calendar years: the limit of periods a year is about the people a
 * shutdown reaches, so a plant's shutdown does not count against another plant's.
 */
async function otherPeriods(ctx: OperationContext, row: CollectiveRow, periods: readonly CollectivePeriod[]): Promise<CollectivePeriod[]> {
  const years = new Set(periods.map(period => LocalDate.parts(period.startsOn).year));
  const others = await ctx.tx.select({ id: C.id, scopeKind: C.scopeKind, scopeIds: C.scopeIds }).from(C)
    .where(and(eq(C.organizationId, ctx.organization.id), eq(C.legalEntityId, row.legalEntityId), inArray(C.state, ['approved', 'applied'])));
  const ids = others.filter(other => other.id !== row.id && scopesMeet(row, other)).map(other => other.id);
  return [...(await periodsOf(ctx, ids)).values()].flat().filter(period => years.has(LocalDate.parts(period.startsOn).year));
}

const ON_LEAVE = 'huvela.time_off_collective.exclusions.on_leave';

/** The population and the pack's answer for the Collective Absence as it stands. */
export async function reviewCollective(ctx: OperationContext, row: CollectiveRow, periods: readonly CollectivePeriod[]): Promise<Reviewed> {
  const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
  const pack = packFor(entity);
  const first = periods[0]?.startsOn;
  const candidates = first ? await candidatesOf(ctx, { legalEntityId: row.legalEntityId, scopeKind: row.scopeKind, scopeIds: row.scopeIds, typeCode: row.typeCode, periods }) : [];
  if (!first || capability(entity, collectiveAbsencePort, first).level === 'unsupported') {
    return {
      status: 'reviewed',
      members: candidates.map(candidate => ({
        candidate,
        outcome: candidate.onLeave ? 'exclude' : 'include',
        reason: candidate.onLeave ? ON_LEAVE : null,
        proportional: false,
        entitledDays: null,
        paidLeaveDays: 0,
        warnings: [],
      })),
      issues: [],
      paidLeaveTypeCode: null,
      stored: { issues: [], pins: [], pack: pack.code, release: pack.release, recordsOnly: true },
      recordsOnly: true,
    };
  }
  const type = await resolveAbsenceType(ctx, { code: row.typeCode, legalEntityId: row.legalEntityId, on: first });
  const review = portFor(entity, collectiveAbsencePort, first).review({
    typeCode: type.code,
    category: type.attributes.category,
    periods,
    otherPeriods: await otherPeriods(ctx, row, periods),
    members: candidates.map(({ relationshipId, kind, startedOn, onLeave, days, firstDay, vestedDays, accruing }) => ({ relationshipId, kind, startedOn, onLeave, days, firstDay, vestedDays, accruing })),
  });
  if (review.status === 'stale_dataset') return review;
  const prefix = `huvela.pack.${pack.code}.time_off.collective`;
  const answers = new Map<Id, CollectiveMemberOutcome>(review.members.map(member => [member.relationshipId, member]));
  return {
    status: 'reviewed',
    members: candidates.map((candidate) => {
      const answer = answers.get(candidate.relationshipId);
      return {
        candidate,
        outcome: answer?.outcome ?? 'include',
        reason: answer?.exclusion ? `${prefix}.exclusions.${answer.exclusion}` : null,
        proportional: answer?.proportional ?? false,
        entitledDays: answer?.entitledDays ?? null,
        paidLeaveDays: answer?.paidLeaveDays ?? 0,
        warnings: (answer?.warnings ?? []).map(code => `${prefix}.warnings.${code}`),
      };
    }),
    issues: review.issues,
    paidLeaveTypeCode: review.paidLeaveTypeCode,
    stored: { issues: review.issues, pins: review.pins, pack: pack.code, release: pack.release },
    recordsOnly: false,
  };
}
