/**
 * What the `agenda` kernel module offers other code to plug into it (ADR 0033). Country Packs
 * import this file and nothing else of the module.
 *
 * - **Agenda Sources.** An area (or the kernel itself, over a pack's statutory calendar) answers,
 *   for a window and a set of Legal Entities, its **Agenda Items**. A source never decides access
 *   and never computes timing: it returns every item it owns with the Data Class of its subject,
 *   and the agenda filters, counts and times them when read. An item links to the owning record
 *   and never copies its rule: its completion and evidence are the owner's (`authoritative`), or,
 *   for a source that declares itself non-authoritative, a mark the agenda stores.
 * - **The statutory calendar dataset** (`agenda.statutory-calendar`): recurring deadlines a pack
 *   ships as data, in the shape below, which the agenda turns into a non-authoritative source.
 *
 * Shapes a dataset holds are type aliases (not interfaces) so that they are JSON values.
 */
import type { DataClass } from '../../db/schema/columns';
import type { DayKind, Shift } from '../calendar';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import type { LocalDate } from '../time';

// ---------------------------------------------------------------------------------------------
// Items

/** What an item is: a dated obligation, a recurring event, a period that closes, assigned work, a milestone. */
export const ITEM_KINDS = ['deadline', 'recurring_event', 'closing_period', 'task', 'milestone'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

/** The owner's word on an item. `open` until done, waived or found not to apply. */
export const COMPLETIONS = ['open', 'done', 'waived', 'not_applicable'] as const;
export type Completion = (typeof COMPLETIONS)[number];

/** Copy parameters: references and plain values, rendered by the client. */
export type ItemParams = Readonly<Record<string, string | number>>;

/** The record that proves an item done, as its owner names it. */
export interface ItemEvidence {
  /** `document`, `filing_receipt`, `acceptance`, `note`, `link`… as the owner calls it. */
  readonly kind: string;
  readonly ref: string;
  /** What the reader sees; a copy key (`huvela.…`) or text the customer typed. */
  readonly label: string;
  /** The Huvela route that shows the evidence, if any. */
  readonly link: string | null;
}

/**
 * Why the item falls due when it does, in words: a copy key with its parameters, the law or act it
 * comes from, what could not be confirmed about it, and the day it would have fallen on before a
 * business-day shift.
 */
export interface ItemExplanation {
  readonly ruleKey: string;
  readonly params?: ItemParams;
  readonly citation?: string | null;
  readonly unconfirmed?: string | null;
  readonly shiftedFrom?: LocalDate | null;
}

/** The subject an item is about, when it is about a person, for access. */
export interface ItemSubject {
  readonly kind: string;
  readonly id: Id;
  readonly personId: Id | null;
  readonly relationshipId?: Id | null;
}

/**
 * One item as a source answers it. The key identifies the obligation and the occurrence, never its
 * current date (`time-off.vacation_notice:<absenceId>`, `br.fgts.monthly:2026-10`): a mark or a
 * history follows the key when the date moves.
 */
export interface AgendaItem {
  readonly key: string;
  /** The Agenda Family the item belongs to, one its source answers; one source answers each family. */
  readonly family: string;
  readonly kind: ItemKind;
  readonly titleKey: string;
  readonly params?: ItemParams;
  readonly legalEntityId: Id;
  readonly establishmentId?: Id | null;
  readonly subject?: ItemSubject | null;
  /** The local date it falls due in the zone of its Legal Entity or Establishment. */
  readonly due: LocalDate;
  /** A period the item runs over (a closing period, a window to act in); `to` is its last day. */
  readonly window?: { readonly from: LocalDate; readonly to: LocalDate } | null;
  readonly explanation: ItemExplanation;
  readonly completion: Completion;
  readonly evidence?: ItemEvidence | null;
  /** The owner's page for the item, or its worklist for a group. */
  readonly link: string | null;
  /** The Data Class of what the item reveals about its subject; `null` when it is about no one. */
  readonly dataClass: DataClass | null;
  /** A group of this many records, linking to the owner's worklist. */
  readonly count?: number | null;
  /** A deadline set by law: when overdue, its responsible people get a notice they cannot mute. */
  readonly statutory?: boolean;
}

// ---------------------------------------------------------------------------------------------
// Sources

/**
 * The Agenda Families: what the Responsibility Matrix is kept by and what an authoritative source
 * replaces a non-authoritative one for. The codes are the Brazil pack's statutory calendar's and
 * the areas' that feed the Agenda; a finer distinction is an item kind inside a family, never a new
 * family. `organization` holds the Organization's own items.
 */
export const AGENDA_FAMILIES = [
  'payroll', 'thirteenth', 'esocial', 'fgts', 'taxes', 'annual_statements', 'terminations', 'benefit_providers', 'collective_agreements',
  'time_off', 'worktime', 'safety', 'occupational_health', 'learning', 'organization',
] as const;
export type AgendaFamilyCode = (typeof AGENDA_FAMILIES)[number];

/** A family with the copy of its name, as the screens list them. */
export interface AgendaFamily {
  readonly code: AgendaFamilyCode;
  readonly labelKey: string;
}

/** What a source is asked: an inclusive window of due dates and the Legal Entities in scope. */
export interface SourceQuery {
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly legalEntityIds: readonly Id[];
}

/**
 * A source's answer. `answered` with its items, saying, if it covers less than asked, the last day
 * it vouches for; `not_covered` when it cannot answer the window at all (a dataset that ends before
 * it, a pack that ships nothing for these entities). A thrown error is reported as `failed`.
 */
export type SourceAnswer
  = | { readonly status: 'answered'; readonly items: readonly AgendaItem[]; readonly coveredUntil?: LocalDate | null }
    | { readonly status: 'not_covered'; readonly reasonKey: string; readonly params?: ItemParams };

/** An Agenda Source as an area registers it from its composition file. */
export interface AgendaSourceDefinition {
  /** `<module>.<snake_case>`: `time-off.formalities`, `br.statutory_calendar`. */
  readonly code: string;
  /** The module that owns the items. */
  readonly area: string;
  /** The families it answers; never `organization`, which holds the Organization's own items. */
  readonly families: readonly AgendaFamilyCode[];
  /**
   * The source owns completion and evidence of its items. A non-authoritative source (a pack's
   * statutory calendar) lets HR mark its items done or waived in the agenda; an authoritative source
   * registered later for the same family replaces it and keeps its marks as history.
   */
  readonly authoritative: boolean;
  /** Its items for the window. Reads only: it runs inside the reader's transaction and never writes. */
  items(ctx: OperationContext, query: SourceQuery): Promise<SourceAnswer>;
}

// ---------------------------------------------------------------------------------------------
// The statutory calendar dataset

export const STATUTORY_CALENDAR_DATASET = 'agenda.statutory-calendar';

/**
 * A deadline rule as a dataset holds it: the calendar kernel's `relative`, `day_of_month` and
 * `last_business_day` rules, with every field present. Evaluated from the anchor of each period.
 */
export type StatutoryRule
  = | { readonly kind: 'relative'; readonly amount: number; readonly unit: 'calendar_days' | 'business_days'; readonly direction: 'after' | 'before'; readonly dayKind: DayKind; readonly shift: Shift }
    | { readonly kind: 'day_of_month'; readonly day: number; readonly months: number; readonly dayKind: DayKind; readonly shift: Shift }
    | { readonly kind: 'last_business_day'; readonly months: number; readonly dayKind: DayKind };

/** How often an obligation recurs: every month (the period is a month), or once a year in a month. */
export type StatutoryRecurrence
  = | { readonly every: 'month' }
    | { readonly every: 'year'; readonly month: number };

/** One recurring statutory deadline of a pack. Not legal advice: each cites its source. */
export type StatutoryDeadline = {
  /** The pack's code, also the stem of every occurrence's key (`br.fgts.monthly:2026-10`). */
  readonly code: string;
  readonly family: string;
  readonly kind: 'deadline' | 'recurring_event' | 'closing_period';
  readonly recurrence: StatutoryRecurrence;
  /** The day of the period the rule counts from: its first day or its last. */
  readonly anchor: 'period_start' | 'period_end';
  readonly rule: StatutoryRule;
  /** `all`: every employer in the pack's country; `when_applicable`: only employers the obligation reaches. */
  readonly applicability: 'all' | 'when_applicable';
  /** The law or act. */
  readonly source: string;
  /** Where the rule is stated: the source of the deadline. */
  readonly reference: string;
  /** What could not be confirmed; shown with the item. `null` when confirmed. */
  readonly unconfirmed: string | null;
};

/** The content of `agenda.statutory-calendar`. */
export type StatutoryCalendarContent = {
  /** Copy prefix of the deadlines' names and rule explanations (`huvela.pack.br.agenda`). */
  readonly labelPrefix: string;
  /** The families the deadlines fall in, with the copy of their names. */
  readonly families: readonly { readonly code: AgendaFamilyCode; readonly labelKey: string }[];
  readonly deadlines: readonly StatutoryDeadline[];
};
