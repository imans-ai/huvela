import { LocalDate } from '../../../../kernel/time';
import type { LocalizedText } from '../../templates/common';

export interface MatrixAxis {
  readonly code: string;
  readonly name?: LocalizedText;
  readonly labels: readonly string[];
}

export interface MatrixDefinition {
  readonly columns: readonly MatrixAxis[];
  readonly rows: readonly MatrixAxis[];
  readonly cells: readonly { column: string; row: string; name: LocalizedText; caption?: LocalizedText }[];
}

export type Placement = { state: 'unplaced' } | { state: 'placed'; column: string; row: string };

export function place(definition: MatrixDefinition, overall: string | null, potential: string | null): Placement {
  const column = overall === null ? undefined : definition.columns.find(axis => axis.labels.includes(overall));
  const row = potential === null ? undefined : definition.rows.find(axis => axis.labels.includes(potential));
  return column && row ? { state: 'placed', column: column.code, row: row.code } : { state: 'unplaced' };
}

export function isStale(asOf: LocalDate, on: LocalDate): boolean {
  return on > LocalDate.addMonths(asOf, 18);
}

export function distribution(codes: readonly string[], ratings: readonly (string | null)[], guideline?: Readonly<Record<string, number>> | null) {
  const total = ratings.filter(code => code !== null).length;
  return codes.map((code) => {
    const count = ratings.filter(rating => rating === code).length;
    return { code, count, actual: total === 0 ? 0 : count * 100 / total, guideline: guideline?.[code] ?? null };
  });
}
