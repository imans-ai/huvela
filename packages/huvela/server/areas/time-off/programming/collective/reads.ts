/**
 * Reading Collective Absences: the Organization's list, and one with its members, the per-person
 * preview until it is applied and the stored outcomes after. Holders of `huvela.time_off.view` read
 * them (the routes check it). The members are people: each is listed only when the viewer's Grant
 * of `view` reaches them, and the others are counted, never named. A member's reason is the pack's
 * or the refusal's copy key, never another absence's type.
 */
import { and, desc, eq, inArray } from 'drizzle-orm';
import { relationshipsIn } from '../../../people';
import { getUnit } from '../../../org';
import { readWithAccess } from '../../../../kernel/access';
import { HuvelaError } from '../../../../kernel/errors';
import { type OperationContext, defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { people } from '../../../../kernel/people-port';
import { getEstablishment } from '../../../../kernel/structure';
import type { LocalDate } from '../../../../kernel/time';
import { formalitiesOfCollective } from '../../formalities/collective';
import type { FormalityView } from '../../formalities/reads';
import { resolveAbsenceType } from '../../types';
import { collectiveAbsenceKind } from './kinds';
import type { CollectiveIssue, CollectivePeriod } from './ports';
import { loadCollective, periodsOf, reviewCollective } from './review';
import { type CollectiveRow, type CollectiveScope, type CollectiveState, type MemberOutcome, timeOffCollectiveAbsence, timeOffCollectiveMember } from './schema';

const VIEW = 'huvela.time_off.view';
const PROGRAM = 'huvela.time_off.program';

const C = timeOffCollectiveAbsence;
const M = timeOffCollectiveMember;

export interface CollectiveScopeItem {
  readonly id: Id;
  /** `null` when it no longer resolves. */
  readonly name: string | null;
}

export interface CollectiveSummary {
  readonly id: Id;
  readonly legalEntityId: Id;
  readonly name: string;
  readonly typeCode: string;
  /** The copy key of a pack type's name, or the Organization type's own names. */
  readonly typeLabelKey: string | null;
  readonly typeLabels: Readonly<Record<string, string>>;
  readonly scopeKind: CollectiveScope;
  readonly scope: readonly CollectiveScopeItem[];
  readonly state: CollectiveState;
  readonly periods: readonly CollectivePeriod[];
  /** Once applied: how many members were written, left out and refused. */
  readonly counts: { readonly included: number; readonly excluded: number; readonly failed: number } | null;
  readonly version: number;
}

export interface CollectiveMemberView {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly personName: string | null;
  /** `include` or `exclude` in the preview; `included`, `excluded` or `failed` once applied. */
  readonly outcome: 'include' | 'exclude' | MemberOutcome;
  /** Copy key of why the member is out or failed. */
  readonly reason: string | null;
  readonly proportional: boolean;
  /** What the member holds for it, as an exact decimal; `null` when unknown. */
  readonly entitledDays: string | null;
  readonly days: number | null;
  readonly paidLeaveDays: number;
  /** Copy keys. */
  readonly warnings: readonly string[];
  readonly periods: readonly CollectivePeriod[];
}

export interface CollectiveDetail extends CollectiveSummary {
  readonly note: string | null;
  /** The pack's issues: as reviewed now in the preview, as stored when it was sent once applied. */
  readonly issues: readonly CollectiveIssue[];
  /** The Country Pack whose copy names the issues, exclusions and warnings; `null` before any review. */
  readonly pack: string | null;
  /** The dataset the pack could not read, when its review is stale. */
  readonly staleDataset: { readonly key: string; readonly coverageUntil: LocalDate } | null;
  readonly approvalCaseId: Id | null;
  /** The members the viewer may see. */
  readonly members: readonly CollectiveMemberView[];
  /** Members outside the viewer's access: counted, not named. */
  readonly hiddenMembers: number;
  /** `true` until applied: the members are the preview, nothing was written. */
  readonly preview: boolean;
  /** No Country Pack review: records only, no statutory check. */
  readonly recordsOnly: boolean;
  readonly formalities: readonly FormalityView[];
  readonly cancelReason: string | null;
  /** What the viewer may do now (the routes check again). */
  readonly can: { readonly edit: boolean; readonly submit: boolean; readonly apply: boolean; readonly cancel: boolean };
}

async function scopeOf(ctx: OperationContext, row: CollectiveRow, on: LocalDate | null): Promise<CollectiveScopeItem[]> {
  const items: CollectiveScopeItem[] = [];
  for (const id of row.scopeIds) {
    try {
      const establishment = row.scopeKind === 'establishments' ? await getEstablishment(ctx, { id }) : null;
      const name = establishment ? establishment.attributes?.name ?? establishment.registrationFormatted : (await getUnit(ctx, { id, on })).node?.name ?? null;
      items.push({ id, name });
    }
    catch (error) {
      if (!(error instanceof HuvelaError) || error.code !== 'not_found') throw error;
      items.push({ id, name: null });
    }
  }
  return items;
}

async function countsOf(ctx: OperationContext, ids: readonly Id[]): Promise<ReadonlyMap<Id, Record<MemberOutcome, number>>> {
  const map = new Map<Id, Record<MemberOutcome, number>>();
  if (ids.length === 0) return map;
  const rows = await ctx.tx.select({ collectiveAbsenceId: M.collectiveAbsenceId, outcome: M.outcome }).from(M)
    .where(and(eq(M.organizationId, ctx.organization.id), inArray(M.collectiveAbsenceId, [...ids])));
  for (const row of rows) {
    const counts = map.get(row.collectiveAbsenceId) ?? { included: 0, excluded: 0, failed: 0 };
    counts[row.outcome] += 1;
    map.set(row.collectiveAbsenceId, counts);
  }
  return map;
}

async function summariesOf(ctx: OperationContext, rows: readonly CollectiveRow[]): Promise<CollectiveSummary[]> {
  const ids = rows.map(row => row.id);
  const periods = await periodsOf(ctx, ids);
  const counts = await countsOf(ctx, ids);
  const out: CollectiveSummary[] = [];
  for (const row of rows) {
    const own = periods.get(row.id) ?? [];
    const first = own[0]?.startsOn ?? null;
    const type = first ? await resolveAbsenceType(ctx, { code: row.typeCode, legalEntityId: row.legalEntityId, on: first }).catch(() => null) : null;
    out.push({
      id: row.id,
      legalEntityId: row.legalEntityId,
      name: row.name,
      typeCode: row.typeCode,
      typeLabelKey: type?.labelKey ?? null,
      typeLabels: type?.labels ?? {},
      scopeKind: row.scopeKind,
      scope: await scopeOf(ctx, row, first),
      state: row.state,
      periods: own,
      counts: row.state === 'applied' || counts.has(row.id) ? counts.get(row.id) ?? { included: 0, excluded: 0, failed: 0 } : null,
      version: row.version,
    });
  }
  return out;
}

/** The Organization's Collective Absences, newest first. */
export const collectiveAbsences = defineQuery('time-off.collectiveAbsences', async (ctx, input: { legalEntityId?: Id | null; state?: CollectiveState | null }): Promise<{ readonly items: readonly CollectiveSummary[] }> => {
  const rows = await ctx.tx.select().from(C)
    .where(and(eq(C.organizationId, ctx.organization.id), input.legalEntityId ? eq(C.legalEntityId, input.legalEntityId) : undefined, input.state ? eq(C.state, input.state) : undefined))
    .orderBy(desc(C.createdAt))
    .limit(200);
  return { items: await summariesOf(ctx, rows) };
});

type MemberRow = {
  id: Id;
  relationshipId: Id;
  personId: Id;
  outcome: MemberOutcome;
  reason: string | null;
  proportional: boolean;
  entitledDays: string | null;
  paidLeaveDays: number;
  warnings: readonly string[];
};

/** The stored members the viewer reaches, through the access kernel; the others counted. */
async function storedMembers(ctx: OperationContext, id: Id): Promise<{ members: CollectiveMemberView[]; hidden: number }> {
  const total = (await ctx.tx.select({ id: M.id }).from(M).where(and(eq(M.organizationId, ctx.organization.id), eq(M.collectiveAbsenceId, id)))).length;
  const rows = await readWithAccess<MemberRow>(ctx, {
    capability: VIEW,
    subjectKind: collectiveAbsenceKind,
    subject: { person: M.personId, relationship: M.relationshipId, legalEntity: M.legalEntityId },
    tables: M,
    query: ({ where, select }) => ctx.tx.select({
      id: M.id,
      relationshipId: M.relationshipId,
      personId: M.personId,
      outcome: M.outcome,
      reason: M.reason,
      proportional: M.proportional,
      entitledDays: M.entitledDays,
      paidLeaveDays: M.paidLeaveDays,
      warnings: M.warnings,
      ...select,
    }).from(M)
      .where(and(eq(M.organizationId, ctx.organization.id), eq(M.collectiveAbsenceId, id), where)) as unknown as Promise<MemberRow[]>,
  });
  const members = rows.flatMap((row): CollectiveMemberView[] => row.relationshipId && row.personId
    ? [{
        relationshipId: row.relationshipId,
        personId: row.personId,
        personName: null,
        outcome: row.outcome ?? 'failed',
        reason: row.reason ?? null,
        proportional: row.proportional ?? false,
        entitledDays: row.entitledDays ?? null,
        days: null,
        paidLeaveDays: row.paidLeaveDays ?? 0,
        warnings: row.warnings ?? [],
        periods: [],
      }]
    : []);
  return { members, hidden: total - members.length };
}

/** The relationships of the Legal Entity the viewer reaches on a date, for the preview. */
async function reachable(ctx: OperationContext, legalEntityId: Id, on: LocalDate, relationshipIds: readonly Id[], personIds: readonly Id[]): Promise<ReadonlySet<Id>> {
  if (relationshipIds.length === 0 || !ctx.can(VIEW)) return new Set();
  const listed = await relationshipsIn(ctx, { legalEntityIds: [legalEntityId], on, filters: { personIds: [...new Set(personIds)] }, reader: { capability: VIEW } });
  return new Set(listed.map(row => row.id));
}

/** One Collective Absence: the preview of its members until applied, their outcomes after. */
export const collectiveAbsence = defineQuery('time-off.collectiveAbsence', async (ctx, input: { id: Id }): Promise<CollectiveDetail> => {
  const { row, periods } = await loadCollective(ctx, input.id);
  const [summary] = await summariesOf(ctx, [row]);
  const preview = row.state !== 'applied' && row.state !== 'cancelled';
  let members: CollectiveMemberView[] = [];
  let hiddenMembers = 0;
  let issues: readonly CollectiveIssue[] = row.review?.issues ?? [];
  let staleDataset: CollectiveDetail['staleDataset'] = null;
  let recordsOnly = row.review?.recordsOnly ?? false;
  let pack: string | null = row.review?.pack ?? null;
  if (preview) {
    const reviewed = await reviewCollective(ctx, row, periods);
    if (reviewed.status === 'stale_dataset') {
      staleDataset = { key: reviewed.key, coverageUntil: reviewed.coverageUntil };
    }
    else {
      issues = reviewed.issues;
      recordsOnly = reviewed.recordsOnly;
      pack = reviewed.stored.pack;
      const first = periods[0]?.startsOn;
      const seen = first
        ? await reachable(ctx, row.legalEntityId, first, reviewed.members.map(member => member.candidate.relationshipId), reviewed.members.map(member => member.candidate.personId))
        : new Set<Id>();
      for (const member of reviewed.members) {
        // A member who joins only a later period is checked on that period's first day.
        const visible = seen.has(member.candidate.relationshipId)
          || (await reachable(ctx, row.legalEntityId, member.candidate.firstDay, [member.candidate.relationshipId], [member.candidate.personId])).has(member.candidate.relationshipId);
        if (!visible) {
          hiddenMembers += 1;
          continue;
        }
        members.push({
          relationshipId: member.candidate.relationshipId,
          personId: member.candidate.personId,
          personName: null,
          outcome: member.outcome,
          reason: member.reason,
          proportional: member.proportional,
          entitledDays: member.entitledDays,
          days: member.candidate.days,
          paidLeaveDays: member.outcome === 'include' ? Math.min(member.paidLeaveDays, member.candidate.days) : 0,
          warnings: member.warnings,
          periods: member.candidate.periods,
        });
      }
    }
  }
  else {
    ({ members, hidden: hiddenMembers } = await storedMembers(ctx, row.id));
  }
  const names = await people(ctx).displayNames(ctx, { personIds: [...new Set(members.map(member => member.personId))], purpose: 'everyday' });
  members = members
    .map(member => ({ ...member, personName: names.get(member.personId) ?? null }))
    .sort((a, b) => (a.personName ?? '').localeCompare(b.personName ?? ''));
  const program = ctx.can(PROGRAM);
  const editable = row.state === 'draft' || row.state === 'rejected';
  return {
    ...summary!,
    note: row.note,
    issues,
    pack,
    staleDataset,
    approvalCaseId: row.approvalCaseId,
    members,
    hiddenMembers,
    preview,
    recordsOnly,
    formalities: row.state === 'applied' || row.state === 'cancelled' ? await formalitiesOfCollective(ctx, { collectiveAbsenceId: row.id }) : [],
    cancelReason: row.cancelReason,
    can: {
      edit: program && editable,
      submit: program && editable && staleDataset === null && !issues.some(issue => issue.level === 'error'),
      apply: program && row.state === 'approved',
      cancel: program && row.state !== 'cancelled',
    },
  };
});
