/**
 * Ports declared by operation group `closing` of the `worktime` area: registries that later groups
 * and areas fill from their composition files, so that closing never imports them. Re-exported by
 * the area's `ports.ts`. Each `register*` returns its unregistration, for tests.
 *
 * - `registerClosingBank` (the `bank` group): what a closing posts to the hour bank, what a
 *   reopening reverses, and the bank section of a statement. Without one, nothing is posted, every
 *   overtime slice goes to pay and the statement has no bank section.
 * - `registerSheetWatches` (the `bank` and `rosters` groups): Watched Streams a closed sheet's Period
 *   Lock adds to the ones closing watches itself (`timeclock.punch`, `worktime.treatment`,
 *   `worktime.declared_time`, `calendar.day`, `rules.resolution`).
 * - `registerPayPeriodSource` (wired by payroll): the Pay Period a Time
 *   Period belongs to, stored as an opaque reference. Without one it stays `null`.
 */
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { StreamWatch } from '../../../kernel/periods';
import type { LocalDate } from '../../../kernel/time';

/** One day of a sheet as closing read it: what a bank posting needs. */
export interface ClosingDay {
  readonly relationshipId: Id;
  readonly day: LocalDate;
  readonly resultId: Id | null;
  readonly quantities: Readonly<Record<string, number>>;
  /** Overtime by kind and night share, with where the calculation sent it. */
  readonly overtime: readonly { readonly kind: string; readonly seconds: number; readonly night: boolean; readonly destination: 'pay' | 'bank' }[];
}

/** The sheet a port is told about. */
export interface ClosingSheet {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate;
  readonly sheetVersion: number;
  /** A termination's final sheet: the bank settles its balance. */
  readonly final: boolean;
}

/** What the bank posted at a closing. */
export interface BankPosting {
  /** Overtime the bank could not take (caps, no enrolment on the day): paid. */
  readonly toPay: readonly { readonly day: LocalDate; readonly kind: string; readonly seconds: number; readonly night: boolean }[];
  /** Quantities payroll receives: `hour_bank_payout`, `hour_bank_settlement`, `hour_bank_discount`. */
  readonly quantities: readonly { readonly kind: string; readonly seconds: number; readonly premiumRate: string | null; readonly day: LocalDate }[];
  readonly balanceSeconds: number;
  readonly findings?: readonly { readonly kind: 'bank_shortfall' | 'reservation_uncovered'; readonly day: LocalDate; readonly seconds: number; readonly sourceRef?: string; readonly reservationId?: Id }[];
}

/** The hour bank as a statement shows it. */
export interface StatementBankSection {
  readonly balanceSeconds: number;
  readonly lots: readonly { readonly earnedOn: LocalDate; readonly expiresOn: LocalDate; readonly remainingSeconds: number }[];
  readonly movements: readonly { readonly postedOn: LocalDate; readonly kind: string; readonly seconds: number }[];
  readonly reservations: readonly import('./domain/statement').StatementReservation[];
}

export interface ClosingBank {
  /** Inside `closeSheets`: posts the sheet's bank entries; `null` when the relationship has no bank. */
  post(ctx: CommandContext, sheet: ClosingSheet, days: readonly ClosingDay[]): Promise<BankPosting | null>;
  /** Inside a reopening: reverses what the closed version posted. */
  reverse(ctx: CommandContext, sheet: ClosingSheet, reason: string): Promise<void>;
  /** The statement's bank section for the sheet; `null` when the relationship has no bank. */
  statement(ctx: OperationContext, sheet: ClosingSheet, findings: NonNullable<BankPosting['findings']>): Promise<StatementBankSection | null>;
}

/** Watches a group adds to a closed sheet's lock. */
export interface SheetWatchSource {
  readonly id: string;
  watches(ctx: OperationContext, sheet: ClosingSheet): Promise<readonly StreamWatch[]>;
}

/** The Pay Period a Time Period feeds, as an opaque reference. */
export interface PayPeriodSource {
  payPeriodOf(ctx: OperationContext, input: { readonly legalEntityId: Id; readonly competence: string; readonly startsOn: LocalDate; readonly endsOn: LocalDate }): Promise<string | null>;
}

let bank: ClosingBank | null = null;
let payPeriods: PayPeriodSource | null = null;
const watchSources = new Map<string, SheetWatchSource>();

/** Registers the hour bank's side of closing (the `bank` group). */
export function registerClosingBank(implementation: ClosingBank): () => void {
  if (bank && bank !== implementation) throw new TypeError('A closing bank is registered twice');
  bank = implementation;
  return () => {
    if (bank === implementation) bank = null;
  };
}
export const closingBank = (): ClosingBank | null => bank;

/** Registers Watched Streams a closed sheet's lock adds (the `bank` and `rosters` groups). */
export function registerSheetWatches(source: SheetWatchSource): () => void {
  const taken = watchSources.get(source.id);
  if (taken && taken !== source) throw new TypeError(`Sheet watch source ${source.id} is registered twice`);
  watchSources.set(source.id, source);
  return () => {
    if (watchSources.get(source.id) === source) watchSources.delete(source.id);
  };
}
export const sheetWatchSources = (): readonly SheetWatchSource[] => [...watchSources.values()];

/** Registers where a Time Period's Pay Period reference comes from (payroll). */
export function registerPayPeriodSource(source: PayPeriodSource): () => void {
  if (payPeriods && payPeriods !== source) throw new TypeError('A pay period source is registered twice');
  payPeriods = source;
  return () => {
    if (payPeriods === source) payPeriods = null;
  };
}
export const payPeriodSource = (): PayPeriodSource | null => payPeriods;
