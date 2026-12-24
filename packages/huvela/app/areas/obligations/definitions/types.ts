/**
 * The pure part of the obligations settings screens: the response shapes of the routes under
 * `/api/huvela/ui/obligations/settings/` (mirrored, never imported from the server), the words of a
 * definition (its name, trigger and deadline rule) and the form schemas with the same shape as the
 * routes' inputs. No Nuxt or Vue runtime import, so Vitest covers it under `test/client/`.
 */
import { z } from 'zod';

type Translate = (key: string, params?: Record<string, unknown>) => string;

export const FILERS = ['processor', 'huvela'] as const;
export type Filer = (typeof FILERS)[number];

export const ORGANIZATION_TRIGGERS = ['monthly', 'yearly', 'admission', 'contract_change', 'personal_data_change', 'leave', 'termination', 'reinstatement', 'run'] as const;
export type OrganizationTrigger = (typeof ORGANIZATION_TRIGGERS)[number];

export const ANCHORS = ['fact_date', 'period_start', 'period_end'] as const;
export type Anchor = (typeof ANCHORS)[number];

export const COMPLETIONS = ['none', 'document', 'receipt', 'payment'] as const;
export type Completion = (typeof COMPLETIONS)[number];

export type DayKind = 'labour' | 'banking';
export type Shift = 'none' | 'earlier' | 'later';

export type DeadlineRule
  = | { readonly kind: 'relative'; readonly amount: number; readonly unit: 'calendar_days' | 'business_days'; readonly direction: 'after' | 'before'; readonly dayKind: DayKind; readonly shift: Shift }
    | { readonly kind: 'day_of_month'; readonly day: number; readonly months: number; readonly dayKind: DayKind; readonly shift: Shift }
    | { readonly kind: 'last_business_day'; readonly months: number; readonly dayKind: DayKind };

export type DefinitionTrigger
  = | { readonly on: Exclude<OrganizationTrigger, 'monthly' | 'yearly'> }
    | { readonly on: 'period'; readonly every: 'month' }
    | { readonly on: 'period'; readonly every: 'year'; readonly month: number };

/** `GET /api/huvela/ui/obligations/settings/definitions`, one definition. */
export interface DefinitionView {
  readonly id: string | null;
  readonly code: string;
  readonly source: 'pack' | 'organization';
  readonly labelKey: string | null;
  readonly name: string | null;
  readonly family: string;
  readonly kind: 'duty' | 'filing';
  readonly eventType: string | null;
  readonly filingFamily: string | null;
  readonly counterparty: string;
  readonly counterpartyKey: string | null;
  readonly trigger: DefinitionTrigger;
  readonly anchor: Anchor;
  readonly rule: DeadlineRule;
  readonly leadDays: number;
  readonly completion: Completion;
  readonly deliverer: 'employer' | 'processor';
  readonly waivable: boolean;
  readonly legalReference: string | null;
  readonly researchReference: string | null;
  readonly unconfirmed: string | null;
  readonly legalEntityIds: readonly string[];
  readonly activeFrom: string | null;
  readonly activeUntil: string | null;
  readonly version: number;
}

export interface DefinitionsView {
  readonly definitions: readonly DefinitionView[];
  readonly pin: { readonly pack: string; readonly key: string; readonly version: string } | null;
  readonly stale: boolean;
  readonly recordsOnly: boolean;
}

/** `GET /api/huvela/ui/obligations/settings/filers`, one Filing Family. */
export interface FilerRow {
  readonly eventType?: string;
  readonly externalPartyId?: string | null;
  readonly filingFamily: string;
  readonly labelKey: string;
  readonly filer: Filer;
  readonly isDefault: boolean;
  readonly from: string | null;
  readonly next: { readonly filer: Filer; readonly from: string } | null;
  readonly engineOnly: boolean;
  readonly version: number;
}

export interface FilersView {
  readonly legalEntityId: string;
  readonly on: string;
  readonly rows: readonly FilerRow[];
}

// ---------------------------------------------------------------------------------------------
// Words

/** The name of a definition: the pack's copy, or the Organization's own text. */
export function definitionName(definition: Pick<DefinitionView, 'labelKey' | 'name' | 'code'>, t: Translate): string {
  if (definition.labelKey) return t(definition.labelKey);
  return definition.name ?? definition.code;
}

/** What opens it: each period, or an event. */
export function triggerText(trigger: DefinitionTrigger, t: Translate): string {
  if (trigger.on === 'period') {
    return trigger.every === 'month'
      ? t('huvela.obligations.definitions.triggers.monthly')
      : t('huvela.obligations.definitions.triggers.yearly_in', { month: t(`huvela.obligations.definitions.months.${trigger.month}`) });
  }
  return t(`huvela.obligations.definitions.triggers.${trigger.on}`);
}

/** The month a day-of-month rule lands in, counted from its anchor's month. */
function monthPhrase(months: number, anchor: Anchor, t: Translate): string {
  if (months === 0) return t(`huvela.obligations.definitions.months_of.same.${anchor}`);
  if (months === 1) return t(`huvela.obligations.definitions.months_of.next.${anchor}`);
  return t(`huvela.obligations.definitions.months_of.later.${anchor}`, { count: months });
}

/** The deadline rule in words, counted from its anchor, with the calendar it counts on. */
export function ruleText(rule: DeadlineRule, anchor: Anchor, t: Translate): string {
  const days = t(`huvela.obligations.definitions.day_kinds.${rule.dayKind}`);
  switch (rule.kind) {
    case 'relative':
      if (rule.amount === 0) return t(`huvela.obligations.definitions.rules.on.${anchor}`, { days });
      return t('huvela.obligations.definitions.rules.relative', {
        count: rule.amount,
        unit: t(`huvela.obligations.definitions.units.${rule.unit}`, { count: rule.amount }),
        when: t(`huvela.obligations.definitions.rules.${rule.direction}.${anchor}`),
        days,
      });
    case 'day_of_month':
      return t('huvela.obligations.definitions.rules.day_of_month', { day: rule.day, month: monthPhrase(rule.months, anchor, t), days });
    case 'last_business_day':
      return t('huvela.obligations.definitions.rules.last_business_day', { month: monthPhrase(rule.months, anchor, t), days });
  }
}

// ---------------------------------------------------------------------------------------------
// Forms

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Who files a Filing Family from a date. */
export const filerFormSchema = z.object({
  filer: z.enum(FILERS),
  from: z.string().regex(DATE, 'huvela.obligations.definitions.errors.date'),
  reason: z.string().trim().max(500),
  externalPartyId: z.union([z.literal(''), z.uuid()]).optional(),
});

export interface FilerFormState {
  filer: Filer;
  from: string;
  reason: string;
  externalPartyId?: string;
}

/** The body of `POST /api/huvela/ui/obligations/settings/filers`. */
export function filerFormInput(state: FilerFormState, legalEntityId: string, filingFamily: string) {
  return { legalEntityId, filingFamily, filer: state.filer, from: state.from, reason: state.reason.trim() || null };
}

/** An Organization-defined obligation, flattened for the form. */
export const definitionFormSchema = (translate: (key: string) => string) => z.object({
  code: z.string().trim().regex(/^[a-z][a-z0-9_]{1,59}$/, { error: () => translate('huvela.obligations.definitions.errors.code') }),
  name: z.string().trim().min(1, { error: () => translate('huvela.obligations.definitions.errors.name') }).max(120),
  counterparty: z.string().trim().min(1, { error: () => translate('huvela.obligations.definitions.errors.counterparty') }).max(120),
  trigger: z.enum(ORGANIZATION_TRIGGERS),
  recurrenceMonth: z.number().int().min(1).max(12),
  anchor: z.enum(ANCHORS),
  ruleKind: z.enum(['relative', 'day_of_month', 'last_business_day']),
  amount: z.number().int().min(0).max(365),
  unit: z.enum(['calendar_days', 'business_days']),
  direction: z.enum(['after', 'before']),
  day: z.number().int().min(1).max(31),
  months: z.number().int().min(0).max(12),
  dayKind: z.enum(['labour', 'banking']),
  shift: z.enum(['none', 'earlier', 'later']),
  leadDays: z.number().int().min(0).max(90),
  completion: z.enum(COMPLETIONS),
  legalReference: z.string().trim().max(200),
  activeFrom: z.string().regex(DATE, { error: () => translate('huvela.obligations.definitions.errors.date') }),
  activeUntil: z.string().refine(value => value === '' || DATE.test(value), { error: () => translate('huvela.obligations.definitions.errors.date') }),
});

export interface DefinitionFormState {
  code: string;
  name: string;
  counterparty: string;
  trigger: OrganizationTrigger;
  recurrenceMonth: number;
  anchor: Anchor;
  ruleKind: DeadlineRule['kind'];
  amount: number;
  unit: 'calendar_days' | 'business_days';
  direction: 'after' | 'before';
  day: number;
  months: number;
  dayKind: DayKind;
  shift: Shift;
  leadDays: number;
  completion: Completion;
  legalReference: string;
  activeFrom: string;
  activeUntil: string;
}

/** The anchors a trigger allows: the fact's date for an event, a day of the period for a recurring one. */
export const anchorsFor = (trigger: OrganizationTrigger): readonly Anchor[] => (trigger === 'monthly' || trigger === 'yearly' ? ['period_start', 'period_end'] : ['fact_date']);

/** The form's state for a new definition, or for one the Organization has. */
export function definitionFormState(today: string, definition: DefinitionView | null = null): DefinitionFormState {
  const state: DefinitionFormState = {
    code: '',
    name: '',
    counterparty: '',
    trigger: 'monthly',
    recurrenceMonth: 1,
    anchor: 'period_end',
    ruleKind: 'relative',
    amount: 3,
    unit: 'business_days',
    direction: 'before',
    day: 10,
    months: 1,
    dayKind: 'labour',
    shift: 'none',
    leadDays: 5,
    completion: 'document',
    legalReference: '',
    activeFrom: today,
    activeUntil: '',
  };
  if (!definition) return state;
  const trigger: OrganizationTrigger = definition.trigger.on === 'period' ? (definition.trigger.every === 'month' ? 'monthly' : 'yearly') : definition.trigger.on;
  const rule = definition.rule;
  return {
    ...state,
    code: definition.code.replace(/^org\./, ''),
    name: definition.name ?? '',
    counterparty: definition.counterparty,
    trigger,
    recurrenceMonth: definition.trigger.on === 'period' && definition.trigger.every === 'year' ? definition.trigger.month : 1,
    anchor: definition.anchor,
    ruleKind: rule.kind,
    amount: rule.kind === 'relative' ? rule.amount : state.amount,
    unit: rule.kind === 'relative' ? rule.unit : state.unit,
    direction: rule.kind === 'relative' ? rule.direction : state.direction,
    day: rule.kind === 'day_of_month' ? rule.day : state.day,
    months: rule.kind === 'relative' ? state.months : rule.months,
    dayKind: rule.dayKind,
    shift: rule.kind === 'last_business_day' ? 'none' : rule.shift,
    leadDays: definition.leadDays,
    completion: definition.completion,
    legalReference: definition.legalReference ?? '',
    activeFrom: definition.activeFrom ?? today,
    activeUntil: definition.activeUntil ?? '',
  };
}

/** The deadline rule the form describes. */
export function ruleOf(state: DefinitionFormState): DeadlineRule {
  if (state.ruleKind === 'relative') return { kind: 'relative', amount: state.amount, unit: state.unit, direction: state.direction, dayKind: state.dayKind, shift: state.shift };
  if (state.ruleKind === 'day_of_month') return { kind: 'day_of_month', day: state.day, months: state.months, dayKind: state.dayKind, shift: state.shift };
  return { kind: 'last_business_day', months: state.months, dayKind: state.dayKind };
}

/** The body of `POST …/settings/definitions` (or `PATCH …/settings/definitions/[id]`). */
export function definitionFormInput(state: DefinitionFormState, legalEntityIds: readonly string[]) {
  const anchors = anchorsFor(state.trigger);
  return {
    code: state.code.trim(),
    name: state.name.trim(),
    counterparty: state.counterparty.trim(),
    legalEntityIds: [...legalEntityIds],
    trigger: state.trigger,
    recurrenceMonth: state.trigger === 'yearly' ? state.recurrenceMonth : null,
    anchor: anchors.includes(state.anchor) ? state.anchor : anchors[0]!,
    rule: ruleOf(state),
    leadDays: state.leadDays,
    completion: state.completion,
    legalReference: state.legalReference.trim() || null,
    activeFrom: state.activeFrom,
    activeUntil: state.activeUntil || null,
  };
}
