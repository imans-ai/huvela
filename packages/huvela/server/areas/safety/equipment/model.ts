import type { LocalDate } from '../../../kernel/time';

export const issueReasons = ['first', 'wear', 'damage', 'loss', 'expiry', 'size_change', 'recatalogued'] as const;
export type IssueReason = typeof issueReasons[number];
export interface ItemDetails {
  manufacturer: string;
  model: string;
  sizes: string[];
  certificate: { number: string; validFrom?: LocalDate; validUntil: LocalDate; checkedOn: LocalDate } | null;
  lot?: string;
  purchasedOn?: LocalDate;
  productExpiry?: LocalDate;
  usefulLifeDays?: number;
  durable: boolean;
  serial?: string;
  inspectedOn?: LocalDate;
  nextInspectionOn?: LocalDate;
  hazards?: string[];
}
