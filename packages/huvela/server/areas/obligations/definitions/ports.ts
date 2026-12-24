/**
 * Ports declared by operation group `definitions` of the `obligations` area (ADR 0053). Re-exported
 * by the area's `ports.ts`, the file Country Packs import.
 *
 * - `obligations.definitions`, a statutory port: the Obligation Definitions a pack ships, as a
 *   dated Statutory Dataset (`obligations.definitions`), with the Agenda Families they fall in, the
 *   pack's Filing Families (the groups of the "who files" setting) and the quota status read. The
 *   `generic` pack implements none: a country without a pack has only the Organization's own
 *   definitions ("records only").
 *
 * The shapes a dataset holds are type aliases (not interfaces) so that they are JSON values.
 */
import type { AgendaFamilyCode } from '../../../kernel/agenda';
import { type DatasetResult, definePort } from '../../../kernel/country';
import type { LocalDate } from '../../../kernel/time';

/** The dataset key every pack uses for its Obligation Definitions. */
export const DEFINITIONS_DATASET = 'obligations.definitions';

/**
 * A deadline rule as a dataset holds it: the calendar kernel's `relative`, `day_of_month` and
 * `last_business_day` rules with every field present, evaluated by the calendar kernel's
 * `deadline` from the anchor of each occurrence.
 */
export type DeadlineRuleData
  = | { readonly kind: 'relative'; readonly amount: number; readonly unit: 'calendar_days' | 'business_days'; readonly direction: 'after' | 'before'; readonly dayKind: 'labour' | 'banking'; readonly shift: 'none' | 'earlier' | 'later' }
    | { readonly kind: 'day_of_month'; readonly day: number; readonly months: number; readonly dayKind: 'labour' | 'banking'; readonly shift: 'none' | 'earlier' | 'later' }
    | { readonly kind: 'last_business_day'; readonly months: number; readonly dayKind: 'labour' | 'banking' };

/**
 * The facts producers report: an event of a relationship (an admission, a contract change, a change
 * of personal data, a leave, a termination, a reinstatement) or a payroll run. A definition answers
 * one of them, or recurs per period.
 */
export const SUBJECT_EVENTS = ['admission', 'contract_change', 'personal_data_change', 'leave', 'termination', 'reinstatement', 'run', 'accident_report', 'health_monitoring', 'work_exposure'] as const;
export type SubjectEvent = (typeof SUBJECT_EVENTS)[number];

/** What gives rise to an occurrence: a subject event, or a period (every month, or once a year in a month) of each Legal Entity. */
export type DefinitionTrigger
  = | { readonly on: SubjectEvent }
    | { readonly on: 'period'; readonly every: 'month' }
    | { readonly on: 'period'; readonly every: 'year'; readonly month: number };

/** A code with the copy of its name. */
export type LabelledCode = { readonly code: string; readonly labelKey: string };

/**
 * One Obligation Definition of a pack. `kind: filing` is a duty to declare one fact as one event
 * of `eventType`, whose deliverer is the "who files" setting of its `filingFamily`; `kind: duty` is
 * any other obligation (a payment, a document to deliver, a monthly declaration the processor
 * makes). Not legal advice: each cites its source and the section of the research it comes from,
 * and keeps what could not be confirmed in `unconfirmed`.
 */
export type PackDefinition = {
  /** The pack's code, also the stem of every occurrence's key (`br.admission_filing`). */
  readonly code: string;
  /** The Agenda Family it falls in. */
  readonly family: AgendaFamilyCode;
  readonly kind: 'duty' | 'filing';
  /** The event a filing declares (`S-2200`); `null` for a duty. */
  readonly eventType: string | null;
  /** The Filing Family of a filing (one the pack declares); `null` for a duty. */
  readonly filingFamily: string | null;
  /** To whom the obligation is owed: a code the pack names (`esocial`, `worker`, `fgts`). */
  readonly counterparty: string;
  readonly trigger: DefinitionTrigger;
  /** The relationship kinds a subject event applies to; empty for every kind, and for a period or a run. */
  readonly appliesTo: readonly string[];
  /**
   * Narrows a subject event by its detail as the producer reports it (`preliminary` for an
   * admission whose details were not all known); `null` for every occurrence.
   */
  readonly variant: string | null;
  /** The day the rule counts from: the fact's date, or the first or last day of the period. */
  readonly anchor: 'fact_date' | 'period_start' | 'period_end';
  readonly rule: DeadlineRuleData;
  /** Days before the due date the obligation counts as "due soon". */
  readonly leadDays: number;
  readonly completion: 'none' | 'document' | 'receipt' | 'payment';
  /** Who delivers a duty by default (a filing's deliverer is the "who files" setting). */
  readonly deliverer: 'employer' | 'processor';
  /** The law or act. */
  readonly source: string;
  /** A further supporting reference for the rule. */
  readonly reference: string;
  /** What could not be confirmed; shown with the obligation. `null` when confirmed. */
  readonly unconfirmed: string | null;
};

/** The content of `obligations.definitions`. */
export type DefinitionsContent = {
  /** Copy prefix of the definitions' names (`huvela.pack.br.obligations`): `<prefix>.definitions.<code without the pack>`. */
  readonly labelPrefix: string;
  readonly definitions: readonly PackDefinition[];
};

/** The quota indicator: a read with its counting base shown, never a filing. */
export type QuotaStatus
  = | { readonly status: 'computed'; readonly quotas: readonly { readonly code: string; readonly labelKey: string; readonly base: number; readonly required: number; readonly filled: number | null; readonly source: string }[] }
    | { readonly status: 'needs_review'; readonly employeeBase: number; readonly establishments: readonly QuotaEstablishment[]; readonly unassigned: number }
    | { readonly status: 'unsupported' };

export interface QuotaEstablishment {
  readonly establishmentId: string;
  readonly employeeBase: number;
  readonly apprentices: number;
}

export interface ObligationDefinitionsPort {
  /** The Agenda Families the pack's definitions fall in, so the register declares its Agenda Source at boot. */
  readonly families: readonly AgendaFamilyCode[];
  /** The Filing Families of the "who files" setting (`tables`, `non_periodic`, `sst`, `periodic` in Brazil). */
  readonly filingFamilies: readonly LabelledCode[];
  /** A Filing Family whose filer may be `huvela` only with an authoritative pack engine (`periodic`). */
  readonly engineOnlyFamilies: readonly string[];
  /** The pack's definitions on a fact date, or why there are none (`stale_dataset` keeps recording). */
  definitions(date: LocalDate): DatasetResult<DefinitionsContent>;
  /** The quota indicator of a Legal Entity on a date. */
  quotaStatus(input: { readonly date: LocalDate; readonly employeeBase: number; readonly establishments: readonly QuotaEstablishment[]; readonly unassigned: number }): QuotaStatus;
}

export const obligationDefinitionsPort = definePort<ObligationDefinitionsPort>({
  name: 'obligations.definitions',
  statutory: true,
  labelKey: 'huvela.obligations.definitions.ports.definitions',
});
