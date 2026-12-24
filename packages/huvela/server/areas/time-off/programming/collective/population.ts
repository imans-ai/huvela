/**
 * The population of a Collective Absence and what the area knows about each member: for each
 * period, the relationships of the Legal Entity in force on its first day (`relationshipsIn`,
 * frozen there) that the scope covers on that day (an Establishment, or a unit with the units below
 * it, read from the people port's Relationship Facts). A member hired after a period started joins
 * only the periods that start after; a member whose relationship ends inside a period is away until
 * its last day. For each member: whether it is on leave (another whole-day absence falls on its
 * days, or it is away today on an absence whose end is open or only estimated, so its return is not
 * known: it counts as already on leave), the days its vested lots of the type hold free on its
 * first day, and the acquisition period in course with its unjustified absences so far.
 *
 * Internal to the group: no access is applied here; the commands and reads decide it.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { relationshipsIn } from '../../../people';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { type RelationshipFacts, people } from '../../../../kernel/people-port';
import { getLegalEntity } from '../../../../kernel/structure';
import { LocalDate, today } from '../../../../kernel/time';
import { timeOffAbsence } from '../../absences/schema';
import { away } from '../../entitlements/absence-core';
import { Quantity } from '../../entitlements/domain/quantity';
import { checkDraw } from '../../entitlements/reservations';
import { regimeLots } from '../links';
import { daysIn } from './domain/split';
import type { CollectiveMemberFacts, CollectivePeriod } from './ports';
import type { CollectiveScope } from './schema';

export interface Candidate extends CollectiveMemberFacts {
  readonly personId: Id;
  readonly legalEntityId: Id;
  /** The member's periods, clipped to the relationship's last day. */
  readonly periods: readonly CollectivePeriod[];
}

export interface PopulationInput {
  readonly legalEntityId: Id;
  readonly scopeKind: CollectiveScope;
  readonly scopeIds: readonly Id[];
  readonly typeCode: string;
  readonly periods: readonly CollectivePeriod[];
}

/** The relationship kinds a Collective Absence may reach; the pack decides who is in. */
const KINDS = ['employee', 'intern', 'officer'] as const;

function inScope(input: PopulationInput, facts: RelationshipFacts): boolean {
  if (input.scopeKind === 'legal_entity') return true;
  if (input.scopeKind === 'establishments') return facts.establishmentId !== 'unknown' && input.scopeIds.includes(facts.establishmentId);
  return facts.unitLine !== 'unknown' && facts.unitLine.some(unit => input.scopeIds.includes(unit));
}

interface Gathered {
  personId: Id;
  kind: string;
  startedOn: LocalDate;
  periods: CollectivePeriod[];
}

/** Who the scope covers on each period's first day, with their periods. */
async function gather(ctx: OperationContext, input: PopulationInput): Promise<Map<Id, Gathered>> {
  const members = new Map<Id, Gathered>();
  for (const period of input.periods) {
    const listed = await relationshipsIn(ctx, { legalEntityIds: [input.legalEntityId], on: period.startsOn, filters: { kinds: [...KINDS] }, reader: 'organization' });
    if (listed.length === 0) continue;
    const facts = await people(ctx).relationshipFacts(ctx, { on: period.startsOn, relationshipIds: listed.map(row => row.id) });
    const covered = new Set(facts.filter(item => inScope(input, item)).map(item => item.relationshipId));
    for (const row of listed) {
      if (!covered.has(row.id)) continue;
      const clipped = row.end !== null && LocalDate.compare(row.end, period.endsOn) < 0 ? { startsOn: period.startsOn, endsOn: row.end } : period;
      const member = members.get(row.id) ?? { personId: row.personId, kind: row.kind, startedOn: row.start, periods: [] };
      member.periods.push(clipped);
      members.set(row.id, member);
    }
  }
  return members;
}

const overlaps = (from: LocalDate, to: LocalDate, period: CollectivePeriod) => LocalDate.compare(from, period.endsOn) <= 0 && LocalDate.compare(period.startsOn, to) <= 0;

/**
 * The members away today on a whole-day absence whose end is open or only estimated: their return
 * is not known, so they are already on leave for the shutdown whatever its dates.
 */
async function onOpenLeave(ctx: OperationContext, legalEntityId: Id, relationshipIds: readonly Id[]): Promise<ReadonlySet<Id>> {
  if (relationshipIds.length === 0) return new Set();
  const entity = await getLegalEntity(ctx, { id: legalEntityId });
  const on = today(ctx.clock, entity.timeZone);
  const entries = await away(ctx, { relationshipIds, from: on, to: on });
  const absenceIds = [...entries.values()].flat().filter(entry => entry.coverage === 'full_day').map(entry => entry.absenceId);
  if (absenceIds.length === 0) return new Set();
  const rows = await ctx.tx.select({ relationshipId: timeOffAbsence.relationshipId, endsOn: timeOffAbsence.endsOn, estimated: timeOffAbsence.expectedEndEstimated })
    .from(timeOffAbsence)
    .where(and(eq(timeOffAbsence.organizationId, ctx.organization.id), inArray(timeOffAbsence.id, [...new Set(absenceIds)])));
  return new Set(rows.filter(row => row.endsOn === null || row.estimated).map(row => row.relationshipId));
}

/** What the member's lots of the type hold: vested days free on the first day, and the period in course. */
async function balanceOf(ctx: OperationContext, input: { relationshipId: Id; typeCode: string; firstDay: LocalDate; days: number }): Promise<Pick<CollectiveMemberFacts, 'vestedDays' | 'accruing'>> {
  const lots = (await regimeLots(ctx, { relationshipId: input.relationshipId, asOf: input.firstDay })).filter(lot => lot.absenceTypeCode === input.typeCode);
  if (lots.length === 0) {
    const draw = await checkDraw(ctx, { relationshipId: input.relationshipId, absenceTypeCode: input.typeCode, quantity: Quantity.of(input.days), on: input.firstDay });
    return { vestedDays: draw.hasLots ? Number(draw.available) : null, accruing: null };
  }
  const vested = lots.filter(lot => lot.state === 'vested' && LocalDate.compare(lot.availableFrom, input.firstDay) <= 0);
  const vestedDays = vested.reduce((sum, lot) => sum + Math.max(0, lot.available), 0);
  const open = lots.find(lot => lot.state === 'accruing' && LocalDate.compare(lot.earnFrom, input.firstDay) < 0) ?? null;
  if (!open) return { vestedDays, accruing: null };
  const lastDay = LocalDate.addDays(input.firstDay, -1);
  const entries = (await away(ctx, { relationshipIds: [input.relationshipId], from: open.earnFrom, to: lastDay })).get(input.relationshipId) ?? [];
  const unjustified = entries.filter(entry => entry.category === 'unjustified' && entry.coverage === 'full_day').reduce((sum, entry) => sum + daysIn(entry), 0);
  return { vestedDays, accruing: { earnFrom: open.earnFrom, unjustified } };
}

/** The members of a Collective Absence with the facts the pack reviews, in the order the people area lists them. */
export async function candidatesOf(ctx: OperationContext, input: PopulationInput): Promise<readonly Candidate[]> {
  if (input.periods.length === 0) return [];
  const members = await gather(ctx, input);
  const ids = [...members.keys()];
  const from = input.periods.map(period => period.startsOn).reduce((a, b) => LocalDate.min(a, b));
  const to = input.periods.map(period => period.endsOn).reduce((a, b) => LocalDate.max(a, b));
  const awayEntries = await away(ctx, { relationshipIds: ids, from, to });
  const openLeave = await onOpenLeave(ctx, input.legalEntityId, ids);
  const out: Candidate[] = [];
  for (const [relationshipId, member] of members) {
    const periods = [...member.periods].sort((a, b) => LocalDate.compare(a.startsOn, b.startsOn));
    const firstDay = periods[0]!.startsOn;
    const days = periods.reduce((sum, period) => sum + daysIn({ from: period.startsOn, to: period.endsOn }), 0);
    const onLeave = openLeave.has(relationshipId) || (awayEntries.get(relationshipId) ?? []).some(entry => entry.coverage === 'full_day' && periods.some(period => overlaps(entry.from, entry.to, period)));
    out.push({
      relationshipId,
      personId: member.personId,
      legalEntityId: input.legalEntityId,
      kind: member.kind,
      startedOn: member.startedOn,
      onLeave,
      days,
      firstDay,
      periods,
      ...(await balanceOf(ctx, { relationshipId, typeCode: input.typeCode, firstDay, days })),
    });
  }
  return out;
}
