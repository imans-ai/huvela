/**
 * What the engine routes return and take (`/api/huvela/ui/journeys/...`), mirrored for the screens:
 * client code never imports `server/`.
 */

export const JOURNEY_KINDS = ['hiring', 'onboarding', 'offboarding', 'move', 'return'] as const;
export type JourneyKind = (typeof JOURNEY_KINDS)[number];

export const JOURNEY_STATES = ['proposed', 'open', 'completed', 'cancelling', 'cancelled'] as const;
export type JourneyState = (typeof JOURNEY_STATES)[number];

export type ItemTaskState = 'open' | 'done' | 'waived' | 'cancelled';
export type ItemClass = 'statutory' | 'operational';
export type ItemOrigin = 'pack' | 'template' | 'ad_hoc' | 'reversal';

export const WAIVER_CLASSES = ['not_applicable', 'held_outside', 'superseded', 'exception'] as const;
export type WaiverClass = (typeof WAIVER_CLASSES)[number];

/** The Reference Dates of each kind, the primary one first (as the server's model). */
export const REFERENCE_DATES: Readonly<Record<JourneyKind, readonly string[]>> = {
  hiring: ['start_date', 'case_opened'],
  onboarding: ['start_date', 'case_opened'],
  offboarding: ['last_day_worked', 'termination_date', 'communicated_at', 'projected_end'],
  move: ['effective_date'],
  return: ['effective_date'],
};

export interface Phase {
  readonly key: string;
  readonly title: string;
  readonly titleKey?: string | null;
}

export interface Progress {
  readonly done: number;
  readonly total: number;
  readonly overdue: number;
}

export interface JourneyCard {
  readonly id: string;
  readonly kind: JourneyKind;
  readonly state: JourneyState;
  readonly personId: string;
  readonly personName: string | null;
  readonly relationshipId: string;
  readonly legalEntityId: string;
  readonly templateName: string | null;
  readonly referenceDate: string | null;
  readonly phase: Phase | null;
  readonly progress: Progress;
  readonly overdueByRole: readonly { readonly role: string | null; readonly count: number }[];
  readonly needsTemplate: boolean;
  readonly unresolved: number;
  readonly link: string;
}

export const WORKLISTS = ['startingSoon', 'leavingSoon', 'proposed', 'needsTemplate', 'unresolved'] as const;
export type Worklist = (typeof WORKLISTS)[number];

export interface Board {
  readonly cards: readonly JourneyCard[];
  readonly worklists: Readonly<Record<Worklist, readonly string[]>>;
  readonly today: string;
}

export interface OwnerName {
  readonly personId: string | null;
  readonly name: string | null;
}

export interface JourneyItem {
  readonly key: string;
  readonly title: string;
  readonly titleKey: string | null;
  readonly phase: string;
  readonly class: ItemClass;
  readonly required: boolean;
  readonly origin: ItemOrigin;
  readonly applicability: 'included' | 'unresolved';
  readonly waiver: string;
  readonly taskId: string;
  readonly taskState: ItemTaskState;
  readonly dueOn: string | null;
  readonly originalDueOn: string | null;
  readonly overdue: boolean;
  readonly owners: readonly OwnerName[];
  readonly ownerRole: string | null;
  readonly dependsOn: readonly string[];
  readonly actionKey: string | null;
  readonly actionStatus: 'open' | 'done' | 'blocked' | 'cancelled' | 'unsupported' | null;
  readonly reversalOutcome: 'reversed' | 'needs_human' | 'nothing_to_reverse' | 'review' | null;
  readonly waiverReasonClass: WaiverClass | null;
  readonly waiverNote: string | null;
  readonly aboutItem: string | null;
  readonly followUpOn: string | null;
  readonly mine: boolean;
  readonly link: string;
}

export interface TemplateExplanation {
  readonly templateId: string;
  readonly name: string;
  readonly outcome: 'selected' | 'not_matched' | 'unresolved' | 'not_tried';
  readonly failed: readonly string[];
  readonly unknown: readonly string[];
}

export interface ItemExplanation {
  readonly key: string;
  readonly title: string;
  readonly titleKey: string | null;
  readonly origin: 'pack' | 'template';
  readonly outcome: 'included' | 'excluded' | 'unresolved';
  readonly reasons: readonly string[];
  readonly predicates: readonly string[];
}

export interface JourneyView {
  readonly id: string;
  readonly kind: JourneyKind;
  readonly state: JourneyState;
  readonly personId: string;
  readonly personName: string | null;
  readonly relationshipId: string;
  readonly legalEntityId: string;
  readonly trigger: { readonly kind: string; readonly ref: string };
  readonly template: { readonly templateId: string; readonly versionId: string; readonly number: number; readonly name: string } | null;
  readonly needsTemplate: boolean;
  readonly pack: { readonly code: string; readonly release: string };
  readonly referenceDates: Readonly<Record<string, string>>;
  readonly originalReferenceDates: Readonly<Record<string, string>>;
  readonly primaryReference: string;
  readonly phases: readonly Phase[];
  readonly items: readonly JourneyItem[];
  readonly roles: readonly { readonly role: string; readonly personId: string; readonly name: string | null; readonly boundAt: string }[];
  readonly explanations: { readonly templates: readonly TemplateExplanation[]; readonly items: readonly ItemExplanation[] };
  readonly progress: Progress;
  readonly openedAt: string;
  readonly releasedAt: string | null;
  readonly completedAt: string | null;
  readonly cancelledAt: string | null;
  readonly cancelReason: string | null;
  readonly may: { readonly manage: boolean; readonly waive: boolean };
  readonly version: number;
}

export interface MyJourney {
  readonly id: string;
  readonly kind: JourneyKind;
  readonly state: JourneyState;
  readonly as: string;
  readonly personName: string | null;
  readonly referenceDate: string | null;
  readonly phases: readonly Phase[];
  readonly items: readonly JourneyItem[];
  readonly progress: Progress;
}

export interface MyJourneys {
  readonly linked: boolean;
  readonly journeys: readonly MyJourney[];
}

/** A typed relationship predicate (the closed vocabulary the selection and the conditions use). */
export type Predicate
  = | { readonly kind: 'legal_entity' | 'establishment' | 'work_location' | 'job' | 'relationship_kind' | 'worker_category' | 'work_arrangement' | 'tenure'; readonly values: readonly string[] }
    | { readonly kind: 'unit'; readonly values: readonly string[]; readonly descendants: boolean }
    | { readonly kind: 'manages_people' };

export type ItemOwner
  = | { readonly kind: 'role'; readonly role: string }
    | { readonly kind: 'line_manager'; readonly level: number }
    | { readonly kind: 'unit_head' }
    | { readonly kind: 'profile_holders'; readonly profile: string };

export type DueRule
  = | { readonly kind: 'reference'; readonly reference: string; readonly offset: number; readonly unit: 'calendar' | 'business'; readonly direction: 'before' | 'after' }
    | { readonly kind: 'after_item'; readonly item: string; readonly offset: number; readonly unit: 'calendar' | 'business' };

export type Completion
  = | { readonly kind: 'confirmation' }
    | { readonly kind: 'document'; readonly documentType: string }
    | { readonly kind: 'acceptance' }
    | { readonly kind: 'questionnaire' }
    | { readonly kind: 'action'; readonly action: string; readonly params: Readonly<Record<string, string | number | boolean>> };

export interface TemplateItem {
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
  readonly conditions: readonly Predicate[];
  readonly completion: Completion;
}

export interface TemplateDefinition {
  readonly phases: readonly Phase[];
  readonly items: readonly TemplateItem[];
}

export interface TemplateSummary {
  readonly id: string;
  readonly kind: JourneyKind;
  readonly name: string;
  readonly position: number;
  readonly catchAll: boolean;
  readonly state: 'draft' | 'published' | 'retired';
  readonly hasDraft: boolean;
  readonly publishedNumber: number | null;
  readonly publishedAt: string | null;
  readonly version: number;
}

export interface CatalogueAction {
  readonly key: string;
  readonly owner: string;
  readonly statutory: boolean;
  readonly provided: boolean;
}

export interface TemplateDetail extends TemplateSummary {
  readonly draft: { readonly selection: readonly Predicate[]; readonly definition: TemplateDefinition; readonly autoOpen: boolean; readonly savedAt: string | null } | null;
  readonly current: { readonly id: string; readonly number: number; readonly selection: readonly Predicate[]; readonly definition: TemplateDefinition; readonly autoOpen: boolean; readonly publishedAt: string } | null;
  readonly versions: readonly { readonly id: string; readonly number: number; readonly publishedAt: string }[];
  readonly actions: readonly CatalogueAction[];
  readonly referenceDates: readonly string[];
}

/** The resolver's answer for one relationship on a date (`GET .../resolve`). */
export interface Resolution {
  readonly kind: JourneyKind;
  readonly on: string;
  readonly template: { readonly templateId: string; readonly number: number; readonly name: string } | null;
  readonly needsTemplate: boolean;
  readonly pack: { readonly code: string; readonly release: string };
  readonly phases: readonly Phase[];
  readonly items: readonly (TemplateItem & { readonly origin: 'pack' | 'template'; readonly applicability: 'included' | 'unresolved'; readonly actionSupported: boolean })[];
  readonly explanations: { readonly templates: readonly TemplateExplanation[]; readonly items: readonly ItemExplanation[] };
}

export interface Holding {
  readonly kind: string;
  readonly label: string;
  readonly ref: string;
  readonly command: string;
  readonly proposedAction: 'reassign' | 'appoint_acting' | 'end' | 'revoke' | 'return' | 'carry_over';
  readonly due: string | null;
  readonly source: string;
}

export interface HoldingsView {
  readonly relationshipId: string;
  readonly date: string;
  readonly holdings: readonly Holding[];
  readonly sources: readonly { readonly kind: string; readonly owner: string; readonly answered: boolean }[];
}

export interface ItemMove {
  readonly key: string;
  readonly class: ItemClass;
  readonly from: string | null;
  readonly to: string | null;
  readonly alreadyMissed: boolean;
  readonly missedAfter: boolean;
  readonly title: string;
  readonly titleKey: string | null;
}

export interface DateChangePreview {
  readonly journeyId: string;
  readonly before: Readonly<Record<string, string>>;
  readonly after: Readonly<Record<string, string>>;
  readonly original: Readonly<Record<string, string>>;
  readonly changed: readonly string[];
  readonly moves: readonly ItemMove[];
  readonly version: number;
}

export interface JourneyChanged {
  readonly journeyId: string;
  readonly state: JourneyState;
  readonly version: number;
}
