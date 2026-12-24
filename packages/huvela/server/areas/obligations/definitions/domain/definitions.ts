/**
 * Obligation Definitions as the register uses them, pure: one shape for a pack's definition and an
 * Organization's, which subject events a definition answers, the occurrences of a recurring
 * definition, the anchor of an occurrence, and the calendar kernel's rule built from a dataset's
 * rule.
 */
import type { DeadlineRule } from '../../../../kernel/calendar';
import { LocalDate } from '../../../../kernel/time';
import type { CompletionEvidence, Deliverer } from '../../register/domain/obligation';
import type { DeadlineRuleData, DefinitionTrigger, PackDefinition, SubjectEvent } from '../ports';

/**
 * What an Organization-defined obligation answers: a month or a year of each Legal Entity, or a
 * subject event the producers report (an admission, a run...).
 */
export const ORGANIZATION_TRIGGERS = [
  'monthly', 'yearly', 'admission', 'contract_change', 'personal_data_change', 'leave', 'termination', 'reinstatement', 'run',
] as const;
export type OrganizationTrigger = (typeof ORGANIZATION_TRIGGERS)[number];

/** The day a definition's rule counts from. */
export const ANCHORS = ['fact_date', 'period_start', 'period_end'] as const;
export type Anchor = (typeof ANCHORS)[number];

/** Who files the events of a Filing Family at a Legal Entity. */
export const FILERS = ['processor', 'huvela'] as const;
export type Filer = (typeof FILERS)[number];

/** The Agenda Family of an Organization-defined obligation that names no other. */
export const ORGANIZATION_FAMILY = 'organization';

/** A definition as the register uses it, whichever its source. */
export interface Definition {
  readonly code: string;
  readonly source: 'pack' | 'organization';
  /** The copy key of its name (pack), or `null` when `name` is the Organization's own text. */
  readonly labelKey: string | null;
  readonly name: string | null;
  readonly family: string;
  readonly kind: 'duty' | 'filing';
  readonly eventType: string | null;
  readonly filingFamily: string | null;
  readonly counterparty: string;
  readonly trigger: DefinitionTrigger;
  readonly appliesTo: readonly string[];
  readonly variant: string | null;
  readonly anchor: Anchor;
  readonly rule: DeadlineRuleData;
  readonly leadDays: number;
  readonly completion: CompletionEvidence;
  readonly deliverer: Deliverer;
  /** Never for a statutory duty. */
  readonly waivable: boolean;
  readonly legalReference: string | null;
  readonly researchReference: string | null;
  readonly unconfirmed: string | null;
}

/**
 * The copy key of a stored definition code: a pack's (`br.admission_filing` →
 * `huvela.pack.br.obligations.definitions.admission_filing`, the prefix every pack's dataset uses),
 * or `null` for an Organization's (`org.…`), whose name is its own text.
 */
export function definitionLabelKey(code: string): string | null {
  const [pack, ...rest] = code.split('.');
  if (!pack || pack === 'org' || rest.length === 0) return null;
  return `huvela.pack.${pack}.obligations.definitions.${rest.join('.')}`;
}

/**
 * The copy key of a pack definition's counterparty (`br.fgts_monthly`, `fgts` →
 * `huvela.pack.br.obligations.counterparties.fgts`), or `null` for an Organization's, whose
 * counterparty is its own text.
 */
export function counterpartyLabelKey(code: string, counterparty: string): string | null {
  const [pack, ...rest] = code.split('.');
  if (!pack || pack === 'org' || rest.length === 0) return null;
  return `huvela.pack.${pack}.obligations.counterparties.${counterparty}`;
}

/** A pack definition as the register uses it. */
export function fromPack(definition: PackDefinition, labelPrefix: string): Definition {
  const rest = definition.code.split('.').slice(1).join('.');
  return {
    code: definition.code,
    source: 'pack',
    labelKey: `${labelPrefix}.definitions.${rest || definition.code}`,
    name: null,
    family: definition.family,
    kind: definition.kind,
    eventType: definition.eventType,
    filingFamily: definition.filingFamily,
    counterparty: definition.counterparty,
    trigger: definition.trigger,
    appliesTo: definition.appliesTo,
    variant: definition.variant,
    anchor: definition.anchor,
    rule: definition.rule,
    leadDays: definition.leadDays,
    completion: definition.completion,
    deliverer: definition.deliverer,
    waivable: false,
    legalReference: definition.source,
    researchReference: definition.reference,
    unconfirmed: definition.unconfirmed,
  };
}

/** The trigger of an Organization definition. */
export function organizationTrigger(trigger: OrganizationTrigger, month: number | null): DefinitionTrigger {
  if (trigger === 'monthly') return { on: 'period', every: 'month' };
  if (trigger === 'yearly') return { on: 'period', every: 'year', month: month ?? 1 };
  return { on: trigger };
}

/** The anchors a trigger allows: the fact's date for a subject event, a day of the period for a recurring one. */
export function anchorsFor(trigger: OrganizationTrigger): readonly Anchor[] {
  return trigger === 'monthly' || trigger === 'yearly' ? ['period_start', 'period_end'] : ['fact_date'];
}

/** The calendar kernel's rule for a dataset's rule. */
export function calendarRule(rule: DeadlineRuleData): DeadlineRule {
  switch (rule.kind) {
    case 'relative':
      return { kind: 'relative', amount: rule.amount, unit: rule.unit, direction: rule.direction, dayKind: rule.dayKind, shift: rule.shift };
    case 'day_of_month':
      return { kind: 'day_of_month', day: rule.day, months: rule.months, dayKind: rule.dayKind, shift: rule.shift };
    case 'last_business_day':
      return { kind: 'last_business_day', months: rule.months, dayKind: rule.dayKind };
  }
}

/** Why a rule a person typed could not be evaluated, named by its copy key's last segment; `null` when it can. */
export function ruleProblem(rule: DeadlineRuleData): 'rule_amount' | 'rule_day' | 'rule_months' | null {
  const whole = (value: number, min: number, max: number) => Number.isInteger(value) && value >= min && value <= max;
  switch (rule.kind) {
    case 'relative':
      return whole(rule.amount, 0, 366) ? null : 'rule_amount';
    case 'day_of_month':
      if (!whole(rule.day, 1, 31)) return 'rule_day';
      return whole(rule.months, 0, 12) ? null : 'rule_months';
    case 'last_business_day':
      return whole(rule.months, 0, 12) ? null : 'rule_months';
  }
}

/** One occurrence of a recurring definition: the period it is about. */
export interface PeriodOccurrence {
  /** First day of the period. */
  readonly start: LocalDate;
  /** Last day of the period. */
  readonly end: LocalDate;
  /** `2026-10` for a month, `2025` for a year. */
  readonly reference: string;
}

/** The month of a date as a period. */
export function monthOf(date: LocalDate): PeriodOccurrence {
  const start = LocalDate.startOfMonth(date);
  const { year, month } = LocalDate.parts(start);
  return { start, end: LocalDate.endOfMonth(start), reference: `${year}-${String(month).padStart(2, '0')}` };
}

/**
 * The periods a recurring trigger generates in a month: a monthly definition generates the month
 * itself; a yearly one generates, in its month, the previous calendar year (which a yearly
 * statement is about). A subject event generates nothing here.
 */
export function occurrencesFor(trigger: DefinitionTrigger, month: LocalDate): PeriodOccurrence[] {
  if (trigger.on !== 'period') return [];
  const current = monthOf(month);
  if (trigger.every === 'month') return [current];
  const { year, month: number } = LocalDate.parts(current.start);
  if (number !== trigger.month) return [];
  return [{ start: LocalDate.parse(`${year - 1}-01-01`), end: LocalDate.parse(`${year - 1}-12-31`), reference: String(year - 1) }];
}

/** The anchor date of an occurrence: the fact's date, or the first or last day of its period. */
export function anchorOf(definition: Pick<Definition, 'anchor'>, input: { readonly factDate?: LocalDate | null; readonly period?: PeriodOccurrence | null }): LocalDate | null {
  if (definition.anchor === 'fact_date') return input.factDate ?? null;
  if (!input.period) return null;
  return definition.anchor === 'period_start' ? input.period.start : input.period.end;
}

/** Whether a definition answers a subject event of a relationship kind (`null` for a run) and variant. */
export function answersEvent(definition: Pick<Definition, 'trigger' | 'appliesTo' | 'variant'>, event: { readonly on: SubjectEvent; readonly kind: string | null; readonly variant: string | null }): boolean {
  if (definition.trigger.on !== event.on) return false;
  if (definition.appliesTo.length > 0 && (event.kind === null || !definition.appliesTo.includes(event.kind))) return false;
  return definition.variant === null || definition.variant === event.variant;
}

/** Whether an Organization definition applies to a Legal Entity on a date. */
export function appliesOn(definition: { readonly legalEntityIds: readonly string[]; readonly activeFrom: LocalDate; readonly activeUntil: LocalDate | null }, legalEntityId: string, date: LocalDate): boolean {
  if (definition.legalEntityIds.length > 0 && !definition.legalEntityIds.includes(legalEntityId)) return false;
  if (LocalDate.compare(date, definition.activeFrom) < 0) return false;
  return definition.activeUntil === null || LocalDate.compare(date, definition.activeUntil) < 0;
}

/**
 * The due date of a rule counted on the calendar alone, used when the calendar cannot answer (its
 * holidays end before the date): the nominal day, not moved off a non-business day. Kept with the
 * obligation as such, so nobody mistakes it for the computed date.
 */
export function nominalDue(rule: DeadlineRuleData, anchor: LocalDate): LocalDate {
  switch (rule.kind) {
    case 'relative':
      return LocalDate.addDays(anchor, rule.direction === 'after' ? rule.amount : -rule.amount);
    case 'day_of_month': {
      const month = LocalDate.addMonths(LocalDate.startOfMonth(anchor), rule.months);
      const last = LocalDate.parts(LocalDate.endOfMonth(month)).day;
      return LocalDate.addDays(month, Math.min(rule.day, last) - 1);
    }
    case 'last_business_day':
      return LocalDate.endOfMonth(LocalDate.addMonths(LocalDate.startOfMonth(anchor), rule.months));
  }
}
