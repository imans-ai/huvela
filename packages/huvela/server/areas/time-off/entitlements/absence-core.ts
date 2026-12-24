/**
 * The one seam between the groups `entitlements` and `requests` and the absence core of the same
 * area (groups `types` and `absences`). Every call into the core goes through here, so the two
 * groups read one small interface:
 *
 * - `typeFacts` / `typesOffered`: an Absence Type (keyed by its code) as `resolveAbsenceType` and
 *   `absenceTypes` answer it, with the effective manager visibility and where its balance comes from
 *   (a regime of the entity's pack that names the code, else a customer policy: the core's
 *   attributes carry no entitlement source);
 * - `away`: `awayOn`, with each stretch's absence type, category, shown type and state, read in one
 *   query for every absence of the range;
 * - `record`: the core's area write path (`recordForArea`), with the request or the notice as the
 *   origin: no Host Permission and no preview token is asked (the Approval Case or the worker's own
 *   right decided), and the past-period guard stays, so a write into a locked period is refused with
 *   `locked_period` and goes to HR;
 * - `cancel`: the core's `cancelForArea`, authorized by the request's own rules.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { capability, portFor } from '../../../kernel/country';
import { HuvelaError } from '../../../kernel/errors';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import type { LocalDate, LocalTime } from '../../../kernel/time';
import { awayOn } from '../absences';
import { segmentsOf } from '../absences/rows';
import { timeOffAbsence } from '../absences/schema';
import { cancelForArea, recordForArea } from '../absences/system-writes';
import { type ResolvedAbsenceType, absenceTypes, effectiveVisibility, resolveAbsenceType } from '../types';
import type { DayPart, Unit } from './domain/units';
import { entitlementRegimesPort } from './ports';

/** The request modes of a type. */
export type RequestMode = 'approval' | 'notification' | 'hr_only' | 'none';

/** Where a type's balance comes from: a statutory regime of the pack, or a customer policy. */
export type EntitlementSource
  = | { readonly kind: 'policy' }
    | { readonly kind: 'regime'; readonly code: string };

/** A type as a screen names it: a pack type by its copy key, an Organization type by its labels. */
export interface TypeName {
  readonly code: string;
  readonly labelKey: string | null;
  readonly labels: Readonly<Record<string, string>>;
}

/** What the `entitlements` group reads of an Absence Type on a date. */
export interface TypeFacts {
  readonly code: string;
  readonly name: TypeName;
  readonly category: string;
  readonly unit: Unit;
  readonly requestMode: RequestMode;
  readonly entitlementSource: EntitlementSource;
  readonly partialDays: boolean;
  readonly openEnd: boolean;
  /** After the core's floor (sickness and accident are always dates only). */
  readonly managerVisibility: 'category' | 'dates_only';
  /** A refusal or a Blackout Period may not deny it: a worker gives notice instead of asking. */
  readonly protected: boolean;
  readonly evidence: 'none' | 'optional' | 'required';
  readonly active: boolean;
}

/** One stretch away, with what the `entitlements` group needs of its absence. */
export interface AwayEntry {
  readonly absenceId: Id;
  readonly typeCode: string;
  readonly category: string;
  /** The type when its visibility is `category`; `null` when a reader other than the worker sees dates only. */
  readonly shownTypeCode: string | null;
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly coverage: 'full_day' | 'partial';
  readonly dayPart: DayPart;
  readonly startTime: LocalTime | null;
  readonly endTime: LocalTime | null;
  readonly provisional: boolean;
  readonly state: 'reported' | 'confirmed';
}

/** One segment `record` wrote, with the quantity it counted. */
export interface RecordedSegment {
  readonly id: Id;
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate;
  readonly quantity: string;
}

export interface RecordInput {
  readonly relationshipId: Id;
  readonly typeCode: string;
  readonly periods: readonly { readonly startsOn: LocalDate; readonly endsOn: LocalDate; readonly dayPart: DayPart; readonly startTime: LocalTime | null; readonly endTime: LocalTime | null }[];
  readonly state: 'confirmed' | 'reported';
  readonly origin: 'request' | 'notice';
  /** The request the Absences come from. */
  readonly originRef: Id;
  readonly note: string | null;
}

/** What `record` wrote: one Absence per period, each with its segments. */
export interface Recorded {
  readonly absences: readonly { readonly absenceId: Id; readonly segments: readonly RecordedSegment[] }[];
  readonly absenceIds: readonly Id[];
  readonly segments: readonly RecordedSegment[];
}

async function regimeCodes(ctx: OperationContext, legalEntityId: Id, on: LocalDate): Promise<ReadonlyMap<string, string>> {
  const entity = await getLegalEntity(ctx, { id: legalEntityId });
  if (capability(entity, entitlementRegimesPort, on).level === 'unsupported') return new Map();
  return new Map(portFor(entity, entitlementRegimesPort, on).regimes.map(regime => [regime.absenceTypeCode, regime.code]));
}

function factsOf(type: ResolvedAbsenceType, regimes: ReadonlyMap<string, string>): TypeFacts {
  const attributes = type.attributes;
  const regime = regimes.get(type.code);
  return {
    code: type.code,
    name: { code: type.code, labelKey: type.labelKey, labels: type.labels },
    category: attributes.category,
    unit: attributes.unit,
    requestMode: attributes.requestMode,
    entitlementSource: regime ? { kind: 'regime', code: regime } : { kind: 'policy' },
    partialDays: attributes.partialDays,
    openEnd: attributes.openEnd,
    managerVisibility: effectiveVisibility(attributes.category, attributes.managerVisibility),
    protected: attributes.protected,
    evidence: attributes.evidence,
    active: type.active,
  };
}

/** A type by its code for a Legal Entity on a date, or `null` when it does not exist there. */
export async function typeFacts(ctx: OperationContext, input: { code: string; legalEntityId: Id; on: LocalDate }): Promise<TypeFacts | null> {
  try {
    const type = await resolveAbsenceType(ctx, input);
    return factsOf(type, await regimeCodes(ctx, input.legalEntityId, input.on));
  }
  catch (error) {
    if (error instanceof HuvelaError && (error.code === 'not_found' || error.code === 'invalid_input')) return null;
    throw error;
  }
}

/** The active types a Legal Entity offers on a date. */
export async function typesOffered(ctx: OperationContext, input: { legalEntityId: Id; on: LocalDate }): Promise<readonly TypeFacts[]> {
  const view = await absenceTypes(ctx, { legalEntityId: input.legalEntityId, on: input.on });
  const regimes = await regimeCodes(ctx, input.legalEntityId, input.on);
  return view.types.filter(type => type.active).map(type => factsOf(type, regimes));
}

/** Same as `typeFacts`; kept for the regime and import callers, which hold a pack code. */
export const typeByCode = typeFacts;

/**
 * Who is away in a range, per relationship, each stretch with its absence's type and state. For the
 * area's own reads, which decide access for the relationship themselves.
 */
export async function away(ctx: OperationContext, input: { relationshipIds: readonly Id[]; from: LocalDate; to: LocalDate }): Promise<ReadonlyMap<Id, readonly AwayEntry[]>> {
  const map = new Map<Id, AwayEntry[]>();
  if (input.relationshipIds.length === 0) return map;
  const stretches = await awayOn(ctx, input);
  const ids = [...new Set(stretches.map(stretch => stretch.absenceId))];
  if (ids.length === 0) return map;
  const rows = await ctx.tx.select({
    id: timeOffAbsence.id,
    typeCode: timeOffAbsence.typeCode,
    category: timeOffAbsence.category,
    shownTypeCode: timeOffAbsence.shownTypeCode,
    state: timeOffAbsence.state,
  }).from(timeOffAbsence)
    .where(and(eq(timeOffAbsence.organizationId, ctx.organization.id), inArray(timeOffAbsence.id, ids)));
  const absences = new Map(rows.map(row => [row.id, row]));
  for (const stretch of stretches) {
    const absence = absences.get(stretch.absenceId);
    if (!absence || (absence.state !== 'reported' && absence.state !== 'confirmed')) continue;
    const entry: AwayEntry = {
      absenceId: stretch.absenceId,
      typeCode: absence.typeCode,
      category: absence.category,
      shownTypeCode: absence.shownTypeCode,
      from: stretch.from,
      to: stretch.to,
      coverage: stretch.coverage,
      dayPart: stretch.dayPart,
      startTime: stretch.startTime,
      endTime: stretch.endTime,
      provisional: stretch.provisional,
      state: absence.state,
    };
    map.set(stretch.relationshipId, [...(map.get(stretch.relationshipId) ?? []), entry]);
  }
  return map;
}

/**
 * The collective vacations of a type a relationship takes with proportional days, for the regime
 * replay: the first day of each and the day the worker returns, as the programming group stored
 * them in the Absence's pack data when it applied the Collective Absence.
 */
export async function collectiveRestarts(ctx: OperationContext, input: { relationshipId: Id; typeCode: string }): Promise<readonly { startsOn: LocalDate; returnOn: LocalDate }[]> {
  const rows = await ctx.tx.select({ startsOn: timeOffAbsence.startsOn, packData: timeOffAbsence.packData }).from(timeOffAbsence)
    .where(and(
      eq(timeOffAbsence.organizationId, ctx.organization.id),
      eq(timeOffAbsence.relationshipId, input.relationshipId),
      eq(timeOffAbsence.typeCode, input.typeCode),
      eq(timeOffAbsence.origin, 'collective'),
      inArray(timeOffAbsence.state, ['reported', 'confirmed']),
    ));
  return rows.flatMap((row) => {
    const collective = (row.packData as { collective?: { proportional?: unknown; returnOn?: unknown } }).collective;
    if (collective?.proportional !== true || typeof collective.returnOn !== 'string') return [];
    return [{ startsOn: row.startsOn, returnOn: collective.returnOn as LocalDate }];
  });
}

/** Writes the Absences of an approved request or a notice (one per period) through the core's area write path. */
export async function record(ctx: CommandContext, input: RecordInput): Promise<Recorded> {
  const absences: { absenceId: Id; segments: readonly RecordedSegment[] }[] = [];
  for (const period of input.periods) {
    const row = await recordForArea(ctx, {
      relationshipId: input.relationshipId,
      typeCode: input.typeCode,
      startsOn: period.startsOn,
      endsOn: period.endsOn,
      dayPart: period.dayPart,
      startTime: period.startTime,
      endTime: period.endTime,
      note: input.note,
      origin: input.origin,
      originRef: input.originRef,
      state: input.state,
    });
    const segments: RecordedSegment[] = [];
    for (const segment of await segmentsOf(ctx, [row.id])) {
      if (segment.removed || segment.endsOn === null) continue;
      segments.push({ id: segment.id, startsOn: segment.startsOn, endsOn: segment.endsOn, quantity: segment.quantity ?? '0' });
    }
    absences.push({ absenceId: row.id, segments });
  }
  return { absences, absenceIds: absences.map(item => item.absenceId), segments: absences.flatMap(item => item.segments) };
}

/** Cancels an Absence a request wrote, authorized by the request's own rules; one already closed is left alone. */
export async function cancel(ctx: CommandContext, input: { absenceId: Id; reason: string }): Promise<void> {
  await cancelForArea(ctx, input);
}
