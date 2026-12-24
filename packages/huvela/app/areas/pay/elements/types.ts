/** The shapes the Pay Element screens read, mirroring the server's views. */
export const ELEMENT_KINDS = ['earning', 'deduction', 'informative', 'employer_charge'] as const;
export const INPUT_UNITS = ['amount', 'hours', 'days', 'units', 'rate'] as const;
export const CALCULATION_KINDS = ['fixed_amount', 'rate_of_base', 'quantity_times_unit', 'table_lookup'] as const;
export const RECURRENCES = ['recurring', 'one_off', 'both'] as const;
export const CHANGE_CHANNELS = ['movement', 'command'] as const;
export type ElementKind = (typeof ELEMENT_KINDS)[number];
export type InputUnit = (typeof INPUT_UNITS)[number];
export type CalculationKind = (typeof CALCULATION_KINDS)[number];
export type Recurrence = (typeof RECURRENCES)[number];
export type ChangeChannel = (typeof CHANGE_CHANNELS)[number];

export interface ClassificationRow {
  readonly id: string;
  readonly validFrom: string;
  readonly validTo: string | null;
  readonly active: boolean;
  readonly packData: Readonly<Record<string, unknown>>;
  readonly needsSpecialist: readonly string[];
  readonly state: 'proposed' | 'approved' | 'refused';
  readonly approvalCaseId: string | null;
  readonly version: number;
}

export interface PayElementRow {
  readonly id: string;
  readonly code: string;
  readonly names: Readonly<Record<string, string>>;
  readonly labelKey: string | null;
  readonly kind: ElementKind;
  readonly inputUnit: InputUnit;
  readonly calculationKinds: readonly CalculationKind[];
  readonly recurrence: Recurrence;
  readonly changeChannel: ChangeChannel;
  readonly fixedPay: boolean;
  readonly source: 'organization' | 'core_starter' | 'pack_starter';
  readonly archived: boolean;
  readonly version: number;
  readonly classification: ClassificationRow | 'missing' | 'not_applicable' | null;
}
