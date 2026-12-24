/**
 * Who a roster plans and with what: the members of its Crews on each date (membership is the
 * Arrangement's `crewId`, so it is dated), the Crews themselves, and the Shift Templates a planner
 * paints with. Reads inside the area's own commands and queries.
 */
import { and, asc, eq, gt, inArray, isNull, lte, or } from 'drizzle-orm';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { type ShiftTemplateContent, templateSeconds, wallSeconds } from '../arrangements/domain/schedules';
import { worktimeArrangement, worktimeCrew, worktimeShiftTemplate, worktimeShiftTemplateVersion } from '../arrangements/schema';
import { refuse } from './kinds';

export interface CrewRow {
  readonly id: Id;
  readonly code: string;
  readonly name: string;
  readonly establishmentId: Id;
  readonly activeFrom: LocalDate;
  readonly activeUntil: LocalDate | null;
  readonly rosterVisible: boolean;
}

/** The Crews by id; every id must be a Crew of the Organization. */
export async function crewsOf(ctx: OperationContext, ids: readonly Id[]): Promise<CrewRow[]> {
  if (ids.length === 0) return [];
  const rows = await ctx.tx.select({
    id: worktimeCrew.id,
    code: worktimeCrew.code,
    name: worktimeCrew.name,
    establishmentId: worktimeCrew.establishmentId,
    activeFrom: worktimeCrew.activeFrom,
    activeUntil: worktimeCrew.activeUntil,
    rosterVisible: worktimeCrew.rosterVisible,
  }).from(worktimeCrew).where(and(eq(worktimeCrew.organizationId, ctx.organization.id), inArray(worktimeCrew.id, [...new Set(ids)]))).orderBy(asc(worktimeCrew.name));
  return rows;
}

/** One relationship's membership of a Crew: the dates its Arrangement names the Crew. */
export interface Membership {
  readonly relationshipId: Id;
  readonly crewId: Id;
  readonly from: LocalDate;
  /** The first date it no longer holds; `null` while open-ended. */
  readonly to: LocalDate | null;
}

/** Every membership of the Crews that overlaps the range. */
export async function membershipsOf(ctx: OperationContext, crewIds: readonly Id[], from: LocalDate, to: LocalDate): Promise<Membership[]> {
  if (crewIds.length === 0) return [];
  const rows = await ctx.tx.select({
    relationshipId: worktimeArrangement.subjectId,
    crewId: worktimeArrangement.crewId,
    from: worktimeArrangement.validFrom,
    to: worktimeArrangement.validTo,
  }).from(worktimeArrangement).where(and(
    eq(worktimeArrangement.organizationId, ctx.organization.id),
    inArray(worktimeArrangement.crewId, [...crewIds]),
    isNull(worktimeArrangement.supersededAt),
    lte(worktimeArrangement.validFrom, to),
    or(isNull(worktimeArrangement.validTo), gt(worktimeArrangement.validTo, from)),
  ));
  return rows.flatMap(row => (row.crewId ? [{ relationshipId: row.relationshipId, crewId: row.crewId, from: row.from, to: row.to }] : []));
}

/** Whether a membership covers a date. */
export const covers = (membership: Pick<Membership, 'from' | 'to'>, date: LocalDate) =>
  LocalDate.compare(membership.from, date) <= 0 && (membership.to === null || LocalDate.compare(date, membership.to) < 0);

/** A roster member: the relationship, its Person and Legal Entity, and the Crews it is in over the range. */
export interface Member {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly start: LocalDate;
  /** The relationship's last day; `null` while open-ended. */
  readonly end: LocalDate | null;
  readonly crewIds: readonly Id[];
  readonly memberships: readonly Membership[];
}

/** The members of the Crews over the range, with their anchors; a relationship the people port does not know is left out. */
export async function membersOf(ctx: OperationContext, crewIds: readonly Id[], from: LocalDate, to: LocalDate): Promise<Member[]> {
  const memberships = await membershipsOf(ctx, crewIds, from, to);
  const byRelationship = new Map<Id, Membership[]>();
  for (const item of memberships) byRelationship.set(item.relationshipId, [...(byRelationship.get(item.relationshipId) ?? []), item]);
  const out: Member[] = [];
  for (const [relationshipId, list] of byRelationship) {
    const facts = await people(ctx).employment(ctx, { relationshipId });
    if (!facts) continue;
    out.push({ relationshipId, personId: facts.personId, legalEntityId: facts.legalEntityId, start: facts.start, end: facts.end, crewIds: [...new Set(list.map(item => item.crewId))], memberships: list });
  }
  return out;
}

/** A Shift Template a planner paints with: its current version and what it spans in wall time. */
export interface PaletteTemplate {
  readonly id: Id;
  readonly code: string;
  readonly name: string;
  readonly versionId: Id;
  readonly content: ShiftTemplateContent;
  readonly contractualSeconds: number;
  /** Seconds from the start of the Operational Day to the first segment and to the last. */
  readonly startSecond: number;
  readonly endSecond: number;
}

function spanOf(content: ShiftTemplateContent): { startSecond: number; endSecond: number } {
  const timed = content.segments.flatMap(segment => (segment.from !== null && segment.to !== null ? [wallSeconds(segment.from), wallSeconds(segment.to)] : []));
  return timed.length === 0 ? { startSecond: 0, endSecond: 0 } : { startSecond: Math.min(...timed), endSecond: Math.max(...timed) };
}

/** The active Shift Templates with their current versions (or the given ones, active or not). */
export async function paletteOf(ctx: OperationContext, ids: readonly Id[] | null = null): Promise<PaletteTemplate[]> {
  if (ids !== null && ids.length === 0) return [];
  const rows = await ctx.tx.select({
    id: worktimeShiftTemplate.id,
    code: worktimeShiftTemplate.code,
    name: worktimeShiftTemplate.name,
    versionId: worktimeShiftTemplateVersion.id,
    content: worktimeShiftTemplateVersion.content,
  }).from(worktimeShiftTemplate)
    .innerJoin(worktimeShiftTemplateVersion, and(
      eq(worktimeShiftTemplateVersion.organizationId, worktimeShiftTemplate.organizationId),
      eq(worktimeShiftTemplateVersion.id, worktimeShiftTemplate.currentVersionId),
    ))
    .where(and(
      eq(worktimeShiftTemplate.organizationId, ctx.organization.id),
      ids === null ? eq(worktimeShiftTemplate.active, true) : inArray(worktimeShiftTemplate.id, [...new Set(ids)]),
    ))
    .orderBy(asc(worktimeShiftTemplate.code));
  return rows.map(row => ({ ...row, contractualSeconds: templateSeconds(row.content), ...spanOf(row.content) }));
}

/** The templates of the ids, every one found, or the refusal naming the first missing. */
export async function templatesById(ctx: OperationContext, ids: readonly Id[]): Promise<Map<Id, PaletteTemplate>> {
  const found = new Map((await paletteOf(ctx, ids)).map(item => [item.id, item]));
  const missing = ids.find(id => !found.has(id));
  if (missing) throw refuse('invalid_input', 'template_not_found', ['shifts'], { templateId: missing });
  return found;
}
