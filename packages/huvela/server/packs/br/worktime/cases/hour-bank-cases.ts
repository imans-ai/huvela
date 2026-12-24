/**
 * Golden cases of the hour bank and closing under Brazilian rules (ADR 0043), as data. Each names
 * the rule it follows (same month, six months by individual written agreement, a year by
 * collective agreement; an expired positive balance and a positive balance at termination are paid
 * as overtime with the premium due; a negative balance is never discounted automatically). A later
 * pass runs them through the pure ledger (`server/areas/worktime/bank/domain/ledger.ts`) and the
 * posting; nothing here is executed by production code. Seconds throughout. Not legal advice: cases
 * marked `pendingValidation` follow a reading that needs specialist
 * validation.
 */

export interface BankMovement {
  /** `credit` earns a lot on `on`; `debit` compensates on `on`; `close` is the closing of a sheet ending on `on`. */
  readonly kind: 'credit' | 'debit' | 'close';
  readonly on: string;
  readonly seconds?: number;
  /** The premium resolved on the day the lot was earned. */
  readonly premiumRate?: string;
  /** A termination's final sheet. */
  readonly final?: boolean;
}

export interface BankCase {
  readonly id: string;
  readonly cites: string;
  readonly description: string;
  readonly plan: {
    readonly modality: 'same_period' | 'individual_agreement' | 'collective_agreement';
    readonly windowMonths: number;
    readonly creditFactor: string;
    readonly dailyCreditMaxSeconds: number | null;
    readonly negativeMaxSeconds: number;
    readonly negativeAtTermination: 'forgive' | 'discount_with_basis';
  };
  /** The resolved `worktime.hour_bank_window` for the modality, which bounds the plan's window. */
  readonly resolvedWindowMonths: number;
  readonly movements: readonly BankMovement[];
  readonly expect: {
    readonly lots: readonly { readonly earnedOn: string; readonly expiresOn: string; readonly remainingSeconds: number }[];
    readonly balanceSeconds: number;
    /** Quantities handed to payroll by the closings, in order. */
    readonly payouts: readonly { readonly kind: 'hour_bank_payout' | 'hour_bank_settlement' | 'hour_bank_discount'; readonly seconds: number; readonly premiumRate: string | null }[];
    /** Debits beyond the negative floor: a deficit, never bank debt. */
    readonly shortfallSeconds?: number;
  };
  readonly pendingValidation?: string;
}

const individual = { modality: 'individual_agreement', windowMonths: 6, creditFactor: '1', dailyCreditMaxSeconds: 7200, negativeMaxSeconds: 0, negativeAtTermination: 'forgive' } as const;

export const BANK_CASES: readonly BankCase[] = [
  {
    id: 'br.bank.example_3_7',
    cites: 'CLT art. 59: individual written agreement of six months (worked example: 1h30 credited on 10/03, 1h compensated on 15/04)',
    description: 'Individual written agreement of six months: 1h30 earned on 10 March, 1h compensated on 15 April leaves 30 minutes on the lot.',
    plan: individual,
    resolvedWindowMonths: 6,
    movements: [
      { kind: 'credit', on: '2026-03-10', seconds: 5400, premiumRate: '0.5' },
      { kind: 'debit', on: '2026-04-15', seconds: 3600 },
    ],
    expect: {
      lots: [{ earnedOn: '2026-03-10', expiresOn: '2026-09-09', remainingSeconds: 1800 }],
      balanceSeconds: 1800,
      payouts: [],
    },
  },
  {
    id: 'br.bank.expiry_paid_with_premium',
    cites: 'CLT art. 59: a balance not compensated in time is paid as overtime with its premium; six-month individual agreement',
    description: 'The remainder of a lot past its expiry is paid at the closing of the sheet that contains the expiry date, with the premium stored on the lot.',
    plan: individual,
    resolvedWindowMonths: 6,
    movements: [
      { kind: 'credit', on: '2026-03-10', seconds: 5400, premiumRate: '0.6' },
      { kind: 'debit', on: '2026-04-15', seconds: 3600 },
      { kind: 'close', on: '2026-09-25' },
    ],
    expect: {
      lots: [{ earnedOn: '2026-03-10', expiresOn: '2026-09-09', remainingSeconds: 0 }],
      balanceSeconds: 0,
      payouts: [{ kind: 'hour_bank_payout', seconds: 1800, premiumRate: '0.6' }],
    },
  },
  {
    id: 'br.bank.first_expiring_first',
    cites: 'CLT art. 59: a debit consumes specific credits, the first to expire first (product reading)',
    description: 'A debit consumes the lot that expires first, not the one earned first under a later plan with a shorter window.',
    plan: { ...individual, windowMonths: 6 },
    resolvedWindowMonths: 6,
    movements: [
      { kind: 'credit', on: '2026-02-02', seconds: 3600, premiumRate: '0.5' },
      { kind: 'credit', on: '2026-03-02', seconds: 3600, premiumRate: '0.5' },
      { kind: 'debit', on: '2026-04-01', seconds: 5400 },
    ],
    expect: {
      lots: [
        { earnedOn: '2026-02-02', expiresOn: '2026-08-01', remainingSeconds: 0 },
        { earnedOn: '2026-03-02', expiresOn: '2026-09-01', remainingSeconds: 1800 },
      ],
      balanceSeconds: 1800,
      payouts: [],
    },
  },
  {
    id: 'br.bank.window_bounded_by_modality',
    cites: 'CLT art. 59: six months by individual written agreement',
    description: 'A plan that asks twelve months under an individual written agreement is bounded to the six months the resolved window allows.',
    plan: { ...individual, windowMonths: 12 },
    resolvedWindowMonths: 6,
    movements: [{ kind: 'credit', on: '2026-05-04', seconds: 3600, premiumRate: '0.5' }],
    expect: {
      lots: [{ earnedOn: '2026-05-04', expiresOn: '2026-11-03', remainingSeconds: 3600 }],
      balanceSeconds: 3600,
      payouts: [],
    },
  },
  {
    id: 'br.bank.same_period_net_paid',
    cites: 'CLT art. 59: compensation within the same month',
    description: 'A same-period plan posts the net of the period at closing and pays what remains in that closing.',
    plan: { modality: 'same_period', windowMonths: 1, creditFactor: '1', dailyCreditMaxSeconds: null, negativeMaxSeconds: 0, negativeAtTermination: 'forgive' },
    resolvedWindowMonths: 1,
    movements: [
      { kind: 'credit', on: '2026-10-06', seconds: 3600, premiumRate: '0.5' },
      { kind: 'debit', on: '2026-10-20', seconds: 1800 },
      { kind: 'close', on: '2026-10-31' },
    ],
    expect: {
      lots: [{ earnedOn: '2026-10-06', expiresOn: '2026-10-31', remainingSeconds: 0 }],
      balanceSeconds: 0,
      payouts: [{ kind: 'hour_bank_payout', seconds: 1800, premiumRate: '0.5' }],
    },
    pendingValidation: 'Same-period compensation without a written instrument (art. 59 §6) and whether the pack may default it on.',
  },
  {
    id: 'br.bank.daily_two_hours',
    cites: 'CLT art. 59: the two-hour daily limit on overtime still applies',
    description: 'Overtime above the plan\'s daily credit maximum of two hours is paid, not banked.',
    plan: individual,
    resolvedWindowMonths: 6,
    movements: [{ kind: 'credit', on: '2026-06-03', seconds: 9000, premiumRate: '0.5' }],
    expect: {
      lots: [{ earnedOn: '2026-06-03', expiresOn: '2026-12-02', remainingSeconds: 7200 }],
      balanceSeconds: 7200,
      payouts: [],
    },
    pendingValidation: 'The two-hour daily limit on banked hours (needs specialist validation).',
  },
  {
    id: 'br.bank.negative_floor',
    cites: 'CLT art. 59: a negative balance needs a legal basis, never an automatic discount',
    description: 'With a negative floor of zero a debit beyond the balance is a deficit (finding bank_shortfall), never bank debt.',
    plan: individual,
    resolvedWindowMonths: 6,
    movements: [
      { kind: 'credit', on: '2026-07-01', seconds: 1800, premiumRate: '0.5' },
      { kind: 'debit', on: '2026-07-10', seconds: 3600 },
    ],
    expect: {
      lots: [{ earnedOn: '2026-07-01', expiresOn: '2026-12-31', remainingSeconds: 0 }],
      balanceSeconds: 0,
      payouts: [],
      shortfallSeconds: 1800,
    },
  },
  {
    id: 'br.bank.termination_settlement',
    cites: 'CLT art. 59: positive hours left at termination are paid with the premium due',
    description: 'The final sheet of a termination settles a positive balance as overtime with each lot\'s premium.',
    plan: individual,
    resolvedWindowMonths: 6,
    movements: [
      { kind: 'credit', on: '2026-03-10', seconds: 1800, premiumRate: '0.5' },
      { kind: 'close', on: '2026-06-01', final: true },
    ],
    expect: {
      lots: [{ earnedOn: '2026-03-10', expiresOn: '2026-09-09', remainingSeconds: 0 }],
      balanceSeconds: 0,
      payouts: [{ kind: 'hour_bank_settlement', seconds: 1800, premiumRate: '0.5' }],
    },
    pendingValidation: 'The premium date that governs a settled or expired lot (earned or paid).',
  },
  {
    id: 'br.bank.termination_negative_forgiven',
    cites: 'CLT art. 59: a negative balance needs a legal basis, never an automatic discount; an expired bank',
    description: 'A negative balance at termination under a plan that says forgive is forgiven and recorded; nothing goes to payroll.',
    plan: { ...individual, negativeMaxSeconds: 3600 },
    resolvedWindowMonths: 6,
    movements: [
      { kind: 'debit', on: '2026-05-20', seconds: 1800 },
      { kind: 'close', on: '2026-05-31', final: true },
    ],
    expect: { lots: [], balanceSeconds: 0, payouts: [] },
  },
];
