/**
 * The CSV export of a hand-off for an external payroll, as a pure function: one row per
 * relationship, kind and dimensions with the item code the Export Profile maps it to, the revision,
 * and reconciliation totals per kind and unit at the end. The first line says it is not a statutory
 * file. Durations are given in minutes with two decimals and in seconds, so either can be
 * reconciled; a `day` quantity is given in days.
 */
import type { Dimensions, ProfileMapping } from '../schema';
import type { QuantityUnit } from './quantities';

export interface CsvQuantity {
  readonly registrationNumber: string | null;
  readonly relationshipId: string;
  readonly name: string | null;
  readonly kind: string;
  readonly unit: QuantityUnit;
  readonly dimensions: Dimensions;
  readonly premiumRate: string | null;
  readonly origin: string;
  readonly originCompetence: string | null;
  readonly value: number;
}

/** The item code a profile maps a kind and its dimensions to: the most specific mapping wins. */
export function codeFor(mappings: readonly ProfileMapping[], kind: string, dimensions: Dimensions): string | null {
  let best: { code: string; score: number } | null = null;
  for (const mapping of mappings) {
    if (mapping.kind !== kind) continue;
    if (mapping.band != null && mapping.band !== dimensions.band) continue;
    if (mapping.night != null && mapping.night !== (dimensions.night ?? false)) continue;
    if (mapping.dayKind != null && mapping.dayKind !== (dimensions.dayKind ?? 'normal')) continue;
    const score = (mapping.band != null ? 1 : 0) + (mapping.night != null ? 1 : 0) + (mapping.dayKind != null ? 1 : 0);
    if (best === null || score > best.score) best = { code: mapping.code, score };
  }
  return best?.code ?? null;
}

/** One CSV cell: quoted when it holds a separator, a quote or a line break; a leading formula sign is neutralised. */
function cell(value: string | number | null): string {
  if (value === null) return '';
  let text = String(value);
  if (typeof value === 'string' && /^[=+\-@]/.test(text)) text = `'${text}`;
  return /[",\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const CSV_HEADER = [
  'revision', 'competence', 'registration_number', 'relationship_id', 'name', 'kind', 'unit', 'band', 'day_kind', 'night', 'premium_rate', 'origin',
  'origin_competence', 'item_code', 'minutes', 'value',
] as const;

/** Minutes with two decimals for a duration; empty for days and counts. */
const minutes = (unit: QuantityUnit, value: number) => (unit === 'second' ? (value / 60).toFixed(2) : null);

export function toCsv(input: {
  readonly revision: number;
  readonly competence: string;
  readonly legalEntity: string;
  readonly mappings: readonly ProfileMapping[];
  readonly quantities: readonly CsvQuantity[];
}): { content: string; rows: number } {
  const lines = [
    cell(`# Time hand-off ${input.legalEntity} ${input.competence} revision ${input.revision}. Not a statutory file (not an AFD or an AEJ).`),
    CSV_HEADER.join(','),
  ];
  const totals = new Map<string, { kind: string; unit: QuantityUnit; value: number }>();
  const sorted = [...input.quantities].sort((a, b) => (a.registrationNumber ?? a.relationshipId).localeCompare(b.registrationNumber ?? b.relationshipId) || a.kind.localeCompare(b.kind));
  for (const item of sorted) {
    lines.push([
      input.revision,
      input.competence,
      item.registrationNumber,
      item.relationshipId,
      item.name,
      item.kind,
      item.unit,
      item.dimensions.band ?? null,
      item.dimensions.dayKind ?? null,
      item.dimensions.night === undefined ? null : item.dimensions.night ? 'yes' : 'no',
      item.premiumRate,
      item.origin,
      item.originCompetence,
      codeFor(input.mappings, item.kind, item.dimensions),
      minutes(item.unit, item.value),
      item.value,
    ].map(cell).join(','));
    const key = `${item.kind}|${item.unit}`;
    totals.set(key, { kind: item.kind, unit: item.unit, value: (totals.get(key)?.value ?? 0) + item.value });
  }
  for (const total of [...totals.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.unit.localeCompare(b.unit))) {
    lines.push(['total', input.competence, null, null, null, total.kind, total.unit, null, null, null, null, null, null, null, minutes(total.unit, total.value), total.value].map(cell).join(','));
  }
  return { content: `${lines.join('\n')}\n`, rows: sorted.length };
}
