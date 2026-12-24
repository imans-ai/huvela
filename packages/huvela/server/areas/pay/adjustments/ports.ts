/**
 * Ports declared by operation group `adjustments` of the `pay` area (ADR 0170).
 * Re-exported by the area's `ports.ts`, the file Country Packs import.
 *
 * - The readjustment Rule Parameters a Collective Agreement clause sets, each on its own clause of
 *   the same agreement: `pay.readjustment_rate` (the percentage, banded by the salary it applies to
 *   when its rows name `salary_up_to`), `pay.readjustment_fixed_amount` (a fixed increase, or the
 *   least increase beside a rate), `pay.readjustment_ceiling` (the largest increase),
 *   `pay.readjustment_proportionality` (the share of the increase for people hired after the
 *   previous data-base, by the month they were hired) and `pay.readjustment_offsets_prior_raises`
 *   (whether increases made since the previous data-base for a reason the pack marks
 *   `compensable_at_data_base` are offset). The planner reads them from the clauses; the resolver
 *   is used only to know whom the agreement covers.
 * - The pack port `pay.adjustment`: `planRows(clause, population, effectDate)`, pure, proposing one
 *   row per relationship with its old and proposed amounts, the explanation, the offsets, the later
 *   intervals a retroactive clause rebuilds and the state `resolved | needs_review | excluded`. The
 *   `generic` pack implements none: a country without a pack cannot plan a Collective Adjustment.
 * - The row reviewers: another area (compensation's `reviewPayProposal`) registers one from its
 *   composition file; its warnings are shown on the rows and never block.
 */
import { definePort } from '../../../kernel/country';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type MoneyValue, type RuleEntry, defineRuleParameter } from '../../../kernel/rules';
import type { LocalDate } from '../../../kernel/time';
import type { PayUnit } from '../base/domain/base-pay';

export const readjustmentRate = defineRuleParameter({
  key: 'pay.readjustment_rate',
  type: 'rate',
  unit: 'fraction',
  labelKey: 'huvela.pay.adjustments.parameters.readjustment_rate',
  // A band names the largest monthly salary it covers, in whole units of the currency; a row
  // naming none covers every salary above the other bands.
  qualifiers: { salary_up_to: { kind: 'integer', min: 1, max: 100_000_000 } },
});

export const readjustmentFixedAmount = defineRuleParameter({
  key: 'pay.readjustment_fixed_amount',
  type: 'money',
  unit: 'per_month',
  labelKey: 'huvela.pay.adjustments.parameters.readjustment_fixed_amount',
});

export const readjustmentCeiling = defineRuleParameter({
  key: 'pay.readjustment_ceiling',
  type: 'money',
  unit: 'per_month',
  labelKey: 'huvela.pay.adjustments.parameters.readjustment_ceiling',
});

export const readjustmentProportionality = defineRuleParameter({
  key: 'pay.readjustment_proportionality',
  type: 'rate',
  unit: 'fraction',
  labelKey: 'huvela.pay.adjustments.parameters.readjustment_proportionality',
  qualifiers: { hire_month: { kind: 'integer', min: 1, max: 12 } },
});

export const readjustmentOffsetsPriorRaises = defineRuleParameter({
  key: 'pay.readjustment_offsets_prior_raises',
  type: 'boolean',
  unit: 'none',
  labelKey: 'huvela.pay.adjustments.parameters.readjustment_offsets_prior_raises',
});

/** Every readjustment parameter, in the order a clause list shows them. */
export const READJUSTMENT_PARAMETERS = [
  readjustmentRate,
  readjustmentFixedAmount,
  readjustmentCeiling,
  readjustmentProportionality,
  readjustmentOffsetsPriorRaises,
] as const;

/** The parameters a Collective Adjustment can be planned from: the clause that states the increase. */
export const PLANNABLE_PARAMETERS: readonly string[] = [readjustmentRate.key, readjustmentFixedAmount.key];

/** The readjustment clause as the planner reads it from the agreement, every term in its wire form. */
export interface ReadjustmentClause {
  readonly agreementTitle: string;
  readonly clauseNumber: string;
  /** The clause's literal text, for the explanation. */
  readonly text: string;
  /** The first day the readjustment holds: the data-base. */
  readonly effectDate: LocalDate;
  /** One year before: hires after it are proportional. */
  readonly previousDataBase: LocalDate;
  /** A rate (`"0.055"`) or banded rows; `null` when the clause states no rate. */
  readonly rate: RuleEntry | null;
  readonly fixedAmount: MoneyValue | null;
  readonly ceiling: MoneyValue | null;
  /** Rows by `hire_month`, or one share for every hire after the previous data-base; `null` when the agreement says nothing. */
  readonly proportionality: RuleEntry | null;
  readonly offsetsPriorRaises: boolean;
}

/** One dated interval of base pay as the planner reads it. */
export interface PlanningSegment {
  readonly from: LocalDate;
  /** The last day, inclusive. */
  readonly to: LocalDate;
  readonly amount: string | null;
  readonly currency: string | null;
  readonly payUnit: PayUnit;
  /** The Timeline row, for the rebuild and the staleness check. */
  readonly rowId: Id;
  /** Whether the increase that started this interval is compensable at the data-base; `null` when it is not a Movement's or its reason has no class. */
  readonly compensable: boolean | null;
}

/** One relationship of the frozen population. */
export interface PlanningSubject {
  readonly relationshipId: Id;
  readonly start: LocalDate;
  /** The last day (inclusive), or `null`. */
  readonly end: LocalDate | null;
  /** Whether a person confirmed that the agreement applies to the relationship on the effect date. */
  readonly applies: boolean;
  /** Base pay from the previous data-base through the last day the rebuild reaches. */
  readonly segments: readonly PlanningSegment[];
}

export const ROW_STATES = ['resolved', 'needs_review', 'excluded'] as const;
export type RowState = (typeof ROW_STATES)[number];

/** A line of a row's explanation: a copy key of the `pay-adjustments` locale file and its parameters. */
export interface ExplanationLine {
  readonly key: string;
  readonly params: Readonly<Record<string, string>>;
}

/** An earlier increase the row offsets. */
export interface RowOffset {
  readonly from: LocalDate;
  /** The increase offset, in the row's currency. */
  readonly amount: string;
  readonly rowId: Id;
}

/** A later interval a retroactive clause rebuilds: what was recorded and what it becomes. */
export interface RowSegment {
  readonly from: LocalDate;
  readonly rowId: Id;
  readonly oldAmount: string;
  readonly newAmount: string;
}

/** One proposed row. */
export interface PlannedRow {
  readonly relationshipId: Id;
  readonly state: RowState;
  /** Why the row is `needs_review` or `excluded` (a copy key's last part), else `null`. */
  readonly reason: string | null;
  /** Base pay in force the day before the effect date (or at the start, for a later hire), and its unit. */
  readonly oldAmount: string | null;
  readonly proposedAmount: string | null;
  readonly currency: string | null;
  readonly payUnit: PayUnit | null;
  readonly explanation: readonly ExplanationLine[];
  readonly offsets: readonly RowOffset[];
  /** Rows after the effect date the readjustment carries into. */
  readonly segments: readonly RowSegment[];
  /** Ended on or after the effect date: a Period Impact and no Movement. */
  readonly leaver: boolean;
}

/** What a pack implements for Collective Adjustments. */
export interface PayAdjustmentPort {
  /**
   * The rows of a readjustment clause for a frozen population, from the effect date: pure. A row the
   * clause does not settle is `needs_review`; a relationship the agreement does not cover is
   * `excluded`; nothing is ever guessed.
   */
  planRows(clause: ReadjustmentClause, population: readonly PlanningSubject[], effectDate: LocalDate): readonly PlannedRow[];
}

export const payAdjustmentPort = definePort<PayAdjustmentPort>({
  name: 'pay.adjustment',
  statutory: true,
  labelKey: 'huvela.pay.adjustments.ports.adjustment',
});

/** A warning another area puts on a row; it never blocks. */
export interface RowWarning {
  readonly relationshipId: Id;
  /** A copy key of the reviewing area's locale file. */
  readonly labelKey: string;
  readonly params?: Readonly<Record<string, string>>;
}

/** What a reviewer reads: the rows to apply, with their proposed amounts. */
export interface ReviewedRow {
  readonly relationshipId: Id;
  readonly proposedAmount: string;
  readonly currency: string;
  readonly payUnit: PayUnit;
}

export interface AdjustmentRowReviewer {
  /** `<module>.<name>`. */
  readonly key: string;
  review(ctx: OperationContext, input: { readonly legalEntityId: Id; readonly effectDate: LocalDate; readonly rows: readonly ReviewedRow[] }): Promise<readonly RowWarning[]>;
}

const reviewers = new Map<string, AdjustmentRowReviewer>();

/** Registers a reviewer of the rows (composition only). Returns its removal, for tests. */
export function registerAdjustmentRowReviewer(reviewer: AdjustmentRowReviewer): () => void {
  if (reviewers.has(reviewer.key) && reviewers.get(reviewer.key) !== reviewer) throw new TypeError(`Adjustment row reviewer ${reviewer.key} is registered already`);
  reviewers.set(reviewer.key, reviewer);
  return () => {
    if (reviewers.get(reviewer.key) === reviewer) reviewers.delete(reviewer.key);
  };
}

/** The registered reviewers, by key. */
export const adjustmentRowReviewers = (): readonly AdjustmentRowReviewer[] => [...reviewers.values()].sort((a, b) => a.key.localeCompare(b.key));
