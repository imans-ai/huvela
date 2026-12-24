/**
 * From a closed Time Sheet version to Time Quantities, as pure functions.
 *
 * - Partition (additive, every worked second once): `regular`, `overtime` (with its band, day kind
 *   and night share as dimensions; the night premium is the overlay, never a third partition).
 * - Overlays (never added to the partition): `night_clock`, `night_converted_extra`,
 *   `break_suppressed`, `standby`, `on_premises_standby`.
 * - Deficit: `late_early` (late arrival plus early leave) and `unjustified_absence` (the rest of the
 *   shortfall, in seconds). Bank: `hour_bank_payout`, `hour_bank_settlement`, `hour_bank_discount`
 *   (posted by the bank). A pack kind: `weekly_rest_lost` (days, Brazil).
 * - Leaves, vacation and other absences are time off's and are never sent from here; mapping kinds
 *   to pay items is payroll's.
 * - A Carried Difference travels with `origin: carried` and its origin competence.
 */
import type { Dimensions } from '../schema';

export const PARTITION_KINDS = ['regular', 'overtime'] as const;
export const OVERLAY_KINDS = ['night_clock', 'night_converted_extra', 'break_suppressed', 'standby', 'on_premises_standby'] as const;
export const DEFICIT_KINDS = ['unjustified_absence', 'late_early'] as const;
export const BANK_KINDS = ['hour_bank_payout', 'hour_bank_settlement', 'hour_bank_discount'] as const;
export const PACK_KINDS = ['weekly_rest_lost'] as const;

export type QuantityUnit = 'second' | 'day' | 'count';
export type QuantityOrigin = 'computed' | 'carried';

/** What a closed sheet version froze, as the hand-off reads it. */
export interface SheetForQuantities {
  readonly periodQuantities: Readonly<Record<string, number>>;
  readonly dayResultIds: readonly string[];
  /** Overtime destined to pay, by day, kind and night share. */
  readonly overtime: readonly { readonly kind: string; readonly seconds: number; readonly night: boolean; readonly resultId: string | null }[];
  /** Overtime the bank could not take, paid. */
  readonly bankToPay: readonly { readonly kind: string; readonly seconds: number; readonly night: boolean }[];
  readonly bankQuantities: readonly { readonly kind: string; readonly seconds: number; readonly premiumRate: string | null }[];
  readonly carried: readonly { readonly originCompetence: string; readonly originDay: string | null; readonly quantities: Readonly<Record<string, number>> }[];
}

export interface QuantityDraft {
  readonly kind: string;
  readonly unit: QuantityUnit;
  readonly value: number;
  readonly dimensions: Dimensions;
  readonly premiumRate: string | null;
  readonly origin: QuantityOrigin;
  readonly originCompetence: string | null;
  readonly originDay: string | null;
  readonly sourceResultIds: readonly string[];
}

const OVERTIME_BANDS = ['overtime_band_1', 'overtime_band_2', 'overtime_rest_day', 'overtime_holiday', 'overtime_weekly'];

/** The dimensions of a calculation's overtime kind. */
export function overtimeDimensions(kind: string, night: boolean): Dimensions {
  const dayKind = kind === 'overtime_rest_day' ? 'rest' : kind === 'overtime_holiday' ? 'holiday' : 'normal';
  return { band: kind === 'overtime_band_2' ? 2 : 1, dayKind, night };
}

/** A stable key of a quantity's grouping: kind, dimensions, premium, origin. */
export function groupKey(item: Pick<QuantityDraft, 'kind' | 'dimensions' | 'premiumRate' | 'origin' | 'originCompetence'>): string {
  const d = item.dimensions;
  return [item.kind, d.band ?? '', d.dayKind ?? '', d.night === undefined ? '' : String(d.night), item.premiumRate ?? '', item.origin, item.originCompetence ?? ''].join('|');
}

function add(into: Map<string, QuantityDraft>, item: QuantityDraft): void {
  if (item.value === 0) return;
  const key = groupKey(item);
  const found = into.get(key);
  into.set(key, found
    ? { ...found, value: found.value + item.value, sourceResultIds: [...new Set([...found.sourceResultIds, ...item.sourceResultIds])] }
    : item);
}

/** The calculation's quantities of a set of days as hand-off kinds, overtime aside. */
function kindsOf(quantities: Readonly<Record<string, number>>): { kind: string; unit: QuantityUnit; value: number }[] {
  const q = (key: string) => quantities[key] ?? 0;
  const lateEarly = q('late') + q('early_leave');
  const out: { kind: string; unit: QuantityUnit; value: number }[] = [
    { kind: 'regular', unit: 'second', value: q('regular') },
    ...OVERLAY_KINDS.map(kind => ({ kind, unit: 'second' as const, value: q(kind) })),
    { kind: 'late_early', unit: 'second', value: lateEarly },
    { kind: 'unjustified_absence', unit: 'second', value: Math.max(0, q('deficit') - lateEarly) + q('deficit_weekly') },
    { kind: 'weekly_rest_lost', unit: 'day', value: q('weekly_rest_lost_days') },
  ];
  return out.filter(item => item.value !== 0);
}

/** The Time Quantities of one closed sheet version. */
export function quantitiesOf(sheet: SheetForQuantities): QuantityDraft[] {
  const out = new Map<string, QuantityDraft>();
  const base = { premiumRate: null, origin: 'computed' as const, originCompetence: null, originDay: null, sourceResultIds: sheet.dayResultIds };
  for (const item of kindsOf(sheet.periodQuantities)) add(out, { ...base, ...item, dimensions: {} });
  for (const slice of sheet.overtime) {
    add(out, { ...base, kind: 'overtime', unit: 'second', value: slice.seconds, dimensions: overtimeDimensions(slice.kind, slice.night), sourceResultIds: slice.resultId ? [slice.resultId] : [] });
  }
  const weekly = sheet.periodQuantities.overtime_weekly ?? 0;
  if (weekly !== 0) add(out, { ...base, kind: 'overtime', unit: 'second', value: weekly, dimensions: overtimeDimensions('overtime_weekly', false) });
  for (const slice of sheet.bankToPay) {
    add(out, { ...base, kind: 'overtime', unit: 'second', value: slice.seconds, dimensions: overtimeDimensions(slice.kind, slice.night), sourceResultIds: [] });
  }
  for (const item of sheet.bankQuantities) {
    add(out, { ...base, kind: item.kind, unit: 'second', value: item.seconds, dimensions: {}, premiumRate: item.premiumRate, sourceResultIds: [] });
  }
  for (const carried of sheet.carried) {
    const origin = { ...base, origin: 'carried' as const, originCompetence: carried.originCompetence, originDay: carried.originDay, sourceResultIds: [] };
    for (const item of kindsOf(carried.quantities)) add(out, { ...origin, ...item, dimensions: {} });
    for (const kind of OVERTIME_BANDS) {
      const value = carried.quantities[kind] ?? 0;
      if (value !== 0) add(out, { ...origin, kind: 'overtime', unit: 'second', value, dimensions: overtimeDimensions(kind, false) });
    }
  }
  return [...out.values()].sort((a, b) => groupKey(a).localeCompare(groupKey(b)));
}

export interface DiffRow {
  readonly relationshipId: string;
  readonly kind: string;
  readonly unit: QuantityUnit;
  readonly dimensions: Dimensions;
  readonly origin: QuantityOrigin;
  readonly originCompetence: string | null;
  readonly from: number;
  readonly to: number;
  readonly delta: number;
}

type Keyed = Pick<QuantityDraft, 'kind' | 'unit' | 'value' | 'dimensions' | 'premiumRate' | 'origin' | 'originCompetence'> & { readonly relationshipId: string };

/** What changed between two revisions, per relationship, kind, dimensions and origin. */
export function diff(before: readonly Keyed[], after: readonly Keyed[]): DiffRow[] {
  const sum = (items: readonly Keyed[]) => {
    const map = new Map<string, { item: Keyed; value: number }>();
    for (const item of items) {
      const key = `${item.relationshipId}#${groupKey(item)}`;
      map.set(key, { item, value: (map.get(key)?.value ?? 0) + item.value });
    }
    return map;
  };
  const a = sum(before);
  const b = sum(after);
  const rows: DiffRow[] = [];
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const from = a.get(key)?.value ?? 0;
    const to = b.get(key)?.value ?? 0;
    if (from === to) continue;
    const item = (b.get(key) ?? a.get(key))!.item;
    rows.push({ relationshipId: item.relationshipId, kind: item.kind, unit: item.unit, dimensions: item.dimensions, origin: item.origin, originCompetence: item.originCompetence, from, to, delta: to - from });
  }
  return rows.sort((x, y) => x.relationshipId.localeCompare(y.relationshipId) || x.kind.localeCompare(y.kind));
}
