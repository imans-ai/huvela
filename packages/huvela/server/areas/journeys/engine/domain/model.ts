/**
 * The vocabulary of the Journey engine (ADR 0080, ADR 0083): kinds, Reference Dates, states, item
 * classes and origins, and the shape of a Journey Template's definition as HR writes it in the
 * editor and as it is stored on a published version. Pure.
 *
 * - A **Journey** is one run of work for an Employment Relationship, keyed by its trigger; it
 *   changes no fact. Its kinds are those of the templates: `hiring`, `onboarding`, `offboarding`,
 *   `move` and `return`. The `hiring` group starts the `hiring` Journey of a Hiring Case.
 * - A **Reference Date** is a named date a due rule counts from; each kind has its own, and one of
 *   them (the primary) is required to open a Journey.
 * - A **Journey Item** is one Task: a title, a Phase, an owner (a Journey Role or an owner rule of
 *   the approver vocabulary), a due rule, dependencies, conditions over the relationship's facts,
 *   `required`, a class (Statutory or Operational) and what completes it (a confirmation, a
 *   document type, an Acceptance, a Questionnaire or a Journey Action).
 * - Phases are groups, not gates: order comes only from dependencies.
 */
import type { RelationshipPredicate } from '../../../../kernel/people-port';

export const JOURNEY_KINDS = ['hiring', 'onboarding', 'offboarding', 'move', 'return'] as const;
export type JourneyKind = (typeof JOURNEY_KINDS)[number];

/**
 * The Reference Dates of each kind, the primary one first: onboarding counts from the start date,
 * offboarding from the last day worked, a move or a return from the effective date.
 */
export const REFERENCE_DATES: Readonly<Record<JourneyKind, readonly [string, ...string[]]>> = {
  hiring: ['start_date', 'case_opened'],
  onboarding: ['start_date', 'case_opened'],
  offboarding: ['last_day_worked', 'termination_date', 'communicated_at', 'projected_end'],
  move: ['effective_date'],
  return: ['effective_date'],
};

/** The Reference Date a Journey of the kind cannot open without. */
export const primaryReference = (kind: JourneyKind): string => REFERENCE_DATES[kind][0];

/**
 * `proposed`: created but not released (a hidden Checklist, no Inbox item, no notification, no
 * action started); `open`; `completed` when every Task is done, waived or cancelled;
 * `cancelling` while reversal Tasks are open; `cancelled`.
 */
export const JOURNEY_STATES = ['proposed', 'open', 'completed', 'cancelling', 'cancelled'] as const;
export type JourneyState = (typeof JOURNEY_STATES)[number];

/** What started a Journey; with its reference it is the idempotency key of `openJourney`. */
export const TRIGGER_KINDS = ['hiring_case', 'offboarding_case', 'movement', 'manual'] as const;
export type TriggerKind = (typeof TRIGGER_KINDS)[number];

/** Statutory Items hold a legal duty; Operational Items never hold one back (ADR 0083). */
export const ITEM_CLASSES = ['statutory', 'operational'] as const;
export type ItemClass = (typeof ITEM_CLASSES)[number];

/** Where a Journey Item came from: the Pack Block, the template, HR on one run, or a cancellation. */
export const ITEM_ORIGINS = ['pack', 'template', 'ad_hoc', 'reversal'] as const;
export type ItemOrigin = (typeof ITEM_ORIGINS)[number];

/** `unresolved`: a condition read a fact that is `unknown`; the item is included and flagged for HR. */
export const APPLICABILITIES = ['included', 'unresolved'] as const;
export type Applicability = (typeof APPLICABILITIES)[number];

/** What a Journey Action's owner answered when asked to reverse it, or `review` for a manual item. */
export const REVERSAL_OUTCOMES = ['reversed', 'needs_human', 'nothing_to_reverse', 'review'] as const;
export type ReversalOutcome = (typeof REVERSAL_OUTCOMES)[number];

/** The states of an item's Task, as the `tasks` kernel names them: waived and cancelled are not done. */
export const ITEM_TASK_STATES = ['open', 'done', 'waived', 'cancelled'] as const;
export type ItemTaskState = (typeof ITEM_TASK_STATES)[number];

/**
 * Why an item was waived: it does not apply, it is held outside Huvela, something else replaced it,
 * or an exception with a follow-up date. Overdue is never a reason.
 */
export const WAIVER_CLASSES = ['not_applicable', 'held_outside', 'superseded', 'exception'] as const;
export type WaiverClass = (typeof WAIVER_CLASSES)[number];

/** How a version of a template stands: a draft, the published version in force, or retired. */
export const TEMPLATE_STATES = ['draft', 'published', 'retired'] as const;
export type TemplateState = (typeof TEMPLATE_STATES)[number];

/** The Journey Roles every Journey has: the Person it is about. Others are bound by name. */
export const SUBJECT_ROLE = 'subject';

/** Who owns a Journey Item: a Journey Role, or an owner rule of the approver vocabulary. */
export type ItemOwner
  = | { readonly kind: 'role'; readonly role: string }
    | { readonly kind: 'line_manager'; readonly level: number }
    | { readonly kind: 'unit_head' }
    | { readonly kind: 'profile_holders'; readonly profile: string };

/**
 * When an item is due: `offset` days before or after a Reference Date, or after the day another
 * item was done or waived, in calendar or business days of the relationship's calendar.
 */
export type DueRule
  = | { readonly kind: 'reference'; readonly reference: string; readonly offset: number; readonly unit: DueUnit; readonly direction: 'before' | 'after' }
    | { readonly kind: 'after_item'; readonly item: string; readonly offset: number; readonly unit: DueUnit };

export const DUE_UNITS = ['calendar', 'business'] as const;
export type DueUnit = (typeof DUE_UNITS)[number];

/** A Journey Action's parameters, as the editor writes them. */
export type ActionParams = Readonly<Record<string, string | number | boolean>>;

/** What completes an item. */
export type Completion
  = | { readonly kind: 'confirmation' }
    | { readonly kind: 'document'; readonly documentType: string }
    | { readonly kind: 'acceptance' }
    | { readonly kind: 'questionnaire' }
    | { readonly kind: 'action'; readonly action: string; readonly params: ActionParams };

export const COMPLETION_KINDS = ['confirmation', 'document', 'acceptance', 'questionnaire', 'action'] as const;

export interface Phase {
  /** Stable within the template: `before_start`. */
  readonly key: string;
  /** As HR wrote it, in the data locale. */
  readonly title: string;
  /** A copy key that replaces the title, for templates in code (the shipped defaults, the Pack Block). */
  readonly titleKey?: string | null;
}

export interface TemplateItem {
  /** Stable within the template, snake_case; `pack_` is reserved for the Pack Block. */
  readonly key: string;
  readonly title: string;
  readonly titleKey?: string | null;
  readonly description?: string | null;
  readonly phase: string;
  readonly class: ItemClass;
  readonly required: boolean;
  readonly owner: ItemOwner;
  readonly due: DueRule | null;
  readonly dependsOn: readonly string[];
  /** Every predicate must hold for the item to be included; empty: always. */
  readonly conditions: readonly RelationshipPredicate[];
  readonly completion: Completion;
}

/** A template's Phases and items: what the editor saves and a published version freezes. */
export interface TemplateDefinition {
  readonly phases: readonly Phase[];
  readonly items: readonly TemplateItem[];
}

/**
 * An item of a Pack Block: a template item that is never removable, and either never waivable or
 * one that may be recorded as held outside Huvela.
 */
export interface PackItem extends TemplateItem {
  readonly waiver: 'never' | 'held_outside';
}

/** The Pack Block of one kind for one relationship: what the Country Pack always adds. */
export interface PackBlock {
  readonly phases: readonly Phase[];
  readonly items: readonly PackItem[];
}

export const EMPTY_BLOCK: PackBlock = { phases: [], items: [] };

/** The prefix of every Pack Block item's key, so a template's keys never collide with the pack's. */
export const PACK_PREFIX = 'pack_';

export const ITEM_KEY = /^[a-z][a-z0-9_]*$/;
export const ROLE_NAME = /^[a-z][a-z0-9_]*$/;
export const MAX_ITEMS = 80;
export const MAX_PHASES = 12;
/** The longest offset a due rule may count, in days: a year and a half. */
export const MAX_OFFSET = 550;
