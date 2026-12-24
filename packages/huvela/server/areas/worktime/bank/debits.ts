import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { treatmentInputs } from '../treatment';
import type { ClosingDay, ClosingSheet } from '../closing/ports';

export async function treatmentDebits(ctx: OperationContext, sheet: Pick<ClosingSheet, 'relationshipId' | 'startsOn' | 'endsOn'>) {
  const { justifications } = await treatmentInputs(ctx, { relationshipIds: [sheet.relationshipId], from: sheet.startsOn, to: sheet.endsOn });
  return (day: ClosingDay): number => {
    let late = day.quantities.late ?? 0;
    let early = day.quantities.early_leave ?? 0;
    let deficit = day.quantities.deficit ?? 0;
    let debit = 0;
    for (const row of justifications) {
      if (row.operationalDay !== day.day || row.disposition !== 'compensate_from_bank') continue;
      const available = row.deviation === 'late' ? late : row.deviation === 'early_leave' ? early : row.deviation === 'missing_hours' ? deficit : 0;
      const seconds = Math.min(available, deficit, row.seconds ?? available);
      if (row.deviation === 'late') late -= seconds;
      if (row.deviation === 'early_leave') early -= seconds;
      deficit -= seconds;
      debit += seconds;
    }
    return debit;
  };
}

export function bankFeed(kind: string): kind is 'overtime_band_1' | 'overtime_band_2' | 'overtime_rest_day' | 'overtime_holiday' {
  return kind === 'overtime_band_1' || kind === 'overtime_band_2' || kind === 'overtime_rest_day' || kind === 'overtime_holiday';
}

export interface BankFinding {
  readonly kind: 'bank_shortfall' | 'reservation_uncovered';
  readonly day: LocalDate;
  readonly seconds: number;
  readonly sourceRef?: string;
  readonly reservationId?: Id;
}
