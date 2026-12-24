/**
 * What a Country Pack ships for governance (ADR 0011): one Statutory Dataset with the same key in
 * every pack, in the shape below. Packs import this file and nothing else of the area.
 *
 * - `governance.deadlines`: the legal deadline of each data-subject right the pack knows, counted
 *   from the day the request was received, and of each communication an incident may owe (to the
 *   data-protection authority, to the data subjects), counted from the day the controller learned of
 *   it. A right or duty the dataset does not list has no legal deadline: the request or incident
 *   shows none, and the Organization follows its own policy. A pack without the dataset knows none.
 *
 * Every entry carries its source and whether a specialist has validated it yet; an entry awaiting
 * validation still counts, and every screen that shows the date it gave says so.
 */
export const DEADLINES_DATASET = 'governance.deadlines';

/**
 * How many days after the anchor a deadline falls. Calendar days may move to the next business day
 * of `dayKind`; business days are counted on `dayKind`. A type alias, not an interface, so a dataset
 * file can hold it as a JSON value.
 */
export type GovernanceDeadlineRule = {
  readonly amount: number;
  readonly unit: 'calendar_days' | 'business_days';
  /** `labour` or `banking` (the calendar's closed list); required for business days. */
  readonly dayKind: 'labour' | 'banking' | null;
  /** Calendar days only: a deadline falling on a day that is not a business day moves to the next one. */
  readonly nextBusinessDay: boolean;
};

/** One deadline with its source. */
export type GovernanceDeadlineEntry = {
  readonly rule: GovernanceDeadlineRule;
  /** The law, article or rule the deadline comes from. */
  readonly source: string;
  /** Not yet validated by a specialist. */
  readonly awaitingValidation: boolean;
  /** What could not be confirmed; `null` when nothing. */
  readonly note: string | null;
};

/** The content of `governance.deadlines`. */
export type GovernanceDeadlinesContent = {
  /** By data-subject right (`confirmation`, `access`, …). */
  readonly requests: { readonly [right: string]: GovernanceDeadlineEntry };
  /** By incident communication (`authority`, `subjects`). */
  readonly incidents: { readonly [duty: string]: GovernanceDeadlineEntry };
};
