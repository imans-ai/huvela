/**
 * The shapes the `base` client group reads and sends, mirroring the routes under
 * `/api/huvela/ui/pay/` (client code never imports server code, not even types).
 */
export const PAY_UNITS = ['hourly', 'daily', 'weekly', 'fortnightly', 'monthly', 'annual', 'per_unit', 'variable_only'] as const;
export type PayUnit = (typeof PAY_UNITS)[number];

/** Units whose rows say what is paid. */
export const DESCRIBED_UNITS: readonly PayUnit[] = ['per_unit', 'variable_only'];

export const SCHEDULE_FREQUENCIES = ['monthly', 'semimonthly', 'biweekly', 'weekly'] as const;
export type ScheduleFrequency = (typeof SCHEDULE_FREQUENCIES)[number];

export const PAYMENT_RULES = ['period_end', 'days_after_period_end', 'day_of_next_month'] as const;
export type PaymentRule = (typeof PAYMENT_RULES)[number];

/** The Movement-form step of the fact group `base_pay` (`<group>.<fact group code>`). */
export const BASE_PAY_STEP = 'base.base_pay';

/** The Pay tab of the Person Record; the server lists it for a viewer whose rule covers pay. */
export const PAY_TAB = 'base.pay';

/** What the step sends under `base_pay`. */
export interface BasePayProposal {
  readonly amount: string | null;
  readonly payUnit: PayUnit;
  readonly unitDescription: string | null;
  readonly payScheduleId: string | null;
}

export interface PayPeriod {
  readonly key: string;
  readonly from: string;
  readonly to: string;
  readonly cutOff: string;
  readonly paymentDate: string;
}

export interface PayScheduleRow {
  readonly id: string;
  readonly legalEntityId: string;
  readonly name: string;
  readonly frequency: ScheduleFrequency;
  readonly anchorDate: string;
  readonly paymentRule: PaymentRule;
  readonly paymentOffset: number;
  readonly cutOffDays: number;
  readonly isDefault: boolean;
  readonly activeFrom: string;
  readonly activeUntil: string | null;
  readonly version: number;
  readonly currentPeriod: PayPeriod;
}

export interface BasePayEntry {
  readonly id: string;
  readonly relationshipId: string;
  readonly legalEntityId: string;
  readonly from: string;
  readonly to: string | null;
  readonly amount: string | null;
  readonly currency: string | null;
  readonly payUnit: PayUnit;
  readonly unitDescription: string | null;
  readonly payScheduleId: string;
  readonly payScheduleName: string;
  readonly kind: 'change' | 'correction';
  readonly reason: string | null;
  readonly origin: 'movement' | 'import' | 'none';
  readonly movementId: string | null;
  readonly current: boolean;
  readonly future: boolean;
}

export interface PayRelationshipView {
  readonly relationshipId: string;
  readonly legalEntityId: string;
  readonly legalEntityName: string;
  readonly current: BasePayEntry | null;
  readonly history: readonly BasePayEntry[];
}

export interface PayView {
  readonly personId: string;
  readonly relationships: readonly PayRelationshipView[];
  readonly hidden: readonly string[];
}

export interface MyPayView {
  readonly linked: boolean;
  readonly relationships: readonly PayRelationshipView[];
  readonly hidden: readonly string[];
}

/** The input of the schedule routes. */
export interface PayScheduleInput {
  readonly legalEntityId: string;
  readonly name: string;
  readonly frequency: ScheduleFrequency;
  readonly anchorDate: string | null;
  readonly paymentRule: PaymentRule;
  readonly paymentOffset: number;
  readonly cutOffDays: number;
  readonly isDefault: boolean;
  readonly activeFrom: string;
  readonly activeUntil: string | null;
}

/** The name the server gives a Legal Entity's first schedule, shown with its translated label. */
export const DEFAULT_SCHEDULE_NAME = 'default';
