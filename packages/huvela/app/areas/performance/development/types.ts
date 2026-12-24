/**
 * The wire types of the `development` routes (`/api/huvela/ui/performance/development/*`), mirrored
 * from the server views. The client never imports server code.
 */
export const PLAN_STATES = ['draft', 'active', 'completed', 'cancelled'] as const;
export type PlanState = (typeof PLAN_STATES)[number];

export const OBJECTIVE_KINDS = ['competency', 'text', 'reference'] as const;
export type ObjectiveKind = (typeof OBJECTIVE_KINDS)[number];

export const OBJECTIVE_STATES = ['open', 'met', 'dropped'] as const;
export type ObjectiveState = (typeof OBJECTIVE_STATES)[number];

export const ACTION_STATES = ['not_started', 'in_progress', 'done', 'cancelled'] as const;
export type ActionState = (typeof ACTION_STATES)[number];

export const ACTION_TAGS = ['experience', 'social', 'formal'] as const;
export type ActionTag = (typeof ACTION_TAGS)[number];

export const OWNER_KINDS = ['person', 'manager', 'mentor'] as const;
export type OwnerKind = (typeof OWNER_KINDS)[number];

export const SHIPPED_ACTION_KINDS = ['practice', 'mentoring', 'reading', 'project', 'certification', 'course', 'other'] as const;

export type LocalizedText = Readonly<Record<string, string>>;
export type PlanLens = 'person' | 'manager' | 'hr' | 'mentor';
export type CancelReason = 'cancelled_by_person' | 'cancelled_by_manager' | 'relationship_ended';

export interface PlanPerson {
  readonly personId: string;
  readonly displayName: string | null;
}

export interface Progress {
  readonly done: number;
  readonly total: number;
  readonly overdue: number;
}

export interface ObjectiveView {
  readonly id: string;
  readonly version: number;
  readonly kind: ObjectiveKind;
  readonly state: ObjectiveState;
  readonly text: string | null;
  readonly competency: {
    readonly id: string;
    readonly name: LocalizedText | null;
    readonly targetLevel: number;
    readonly currentLevel: { readonly level: number; readonly name: LocalizedText | null } | null;
  } | null;
  readonly reference: {
    readonly kind: string;
    readonly labelKey: string | null;
    readonly id: string;
    readonly label: string | null;
    readonly href: string | null;
    readonly available: boolean;
  } | null;
  readonly fromResult: boolean;
}

export interface ActionView {
  readonly id: string;
  readonly version: number;
  readonly objectiveId: string | null;
  readonly kind: string;
  readonly kindLabelKey: string | null;
  readonly derived: boolean;
  readonly title: string;
  readonly tag: ActionTag | null;
  readonly owner: { readonly kind: OwnerKind; readonly personId: string | null; readonly displayName: string | null };
  readonly dueOn: string | null;
  readonly state: ActionState;
  readonly overdue: boolean;
  readonly ref: { readonly id: string; readonly label: string | null; readonly href: string | null } | null;
  readonly link: string | null;
  readonly note: string | null;
  readonly completedOn: string | null;
  readonly progress: 'state' | 'cancel' | null;
}

export interface PlanView {
  readonly id: string;
  readonly version: number;
  readonly role: PlanLens;
  readonly person: PlanPerson;
  readonly title: string;
  readonly targetOn: string | null;
  readonly state: PlanState;
  readonly draftedBy: 'person' | 'manager';
  readonly drafter: PlanPerson;
  readonly acceptedAt: string | null;
  readonly activatedAt: string | null;
  readonly notSeenByPerson: boolean;
  readonly closedOn: string | null;
  readonly cancelReason: CancelReason | null;
  readonly progress: Progress;
  readonly objectives: readonly ObjectiveView[];
  readonly actions: readonly ActionView[];
  readonly can: { readonly edit: boolean; readonly accept: boolean; readonly activate: boolean; readonly complete: boolean; readonly cancel: boolean };
}

export interface PersonPlans {
  readonly person: PlanPerson & { readonly hasAccount: boolean };
  readonly lens: PlanLens;
  readonly active: PlanView | null;
  readonly draft: PlanView | null;
  readonly past: readonly PlanView[];
  readonly canDraft: boolean;
}

export interface TeamPlanRow {
  readonly person: PlanPerson & { readonly hasAccount: boolean };
  readonly plan: {
    readonly id: string;
    readonly title: string;
    readonly state: PlanState;
    readonly draftedBy: 'person' | 'manager';
    readonly notSeenByPerson: boolean;
    readonly progress: Progress;
  } | null;
  readonly awaitingAcceptance: boolean;
}

export interface DevelopmentOptions {
  readonly actionKinds: readonly { readonly key: string; readonly labelKey: string | null; readonly picker: string | null; readonly contributed: boolean }[];
  readonly referenceKinds: readonly { readonly key: string; readonly labelKey: string; readonly picker: string }[];
}

export interface ProposedObjective {
  readonly kind: 'competency';
  readonly competencyId: string;
  readonly name: LocalizedText;
  readonly targetLevel: number;
  readonly targetLevelName: LocalizedText | null;
  readonly assessedLevel: number | null;
  readonly sourceResultVersionId: string;
}

export interface Proposal {
  readonly reviewId: string;
  readonly personId: string;
  readonly resultVersionId: string;
  readonly planId: string | null;
  readonly objectives: readonly ProposedObjective[];
}

export interface PlanChanged {
  readonly id: string;
  readonly state: PlanState;
  readonly version: number;
}

export interface ItemChanged {
  readonly id: string;
  readonly version: number;
}

export interface ObjectiveInput {
  kind: ObjectiveKind;
  competencyId?: string | null;
  targetLevel?: number | null;
  referenceKind?: string | null;
  referenceId?: string | null;
  text?: string | null;
  sourceResultVersionId?: string | null;
}

export interface SaveObjectiveInput extends Partial<ObjectiveInput> {
  objectiveId?: string | null;
  state?: ObjectiveState | null;
}

export interface SaveActionInput {
  actionId?: string | null;
  kind?: string | null;
  title?: string | null;
  objectiveId?: string | null;
  tag?: ActionTag | null;
  ownerKind?: OwnerKind | null;
  ownerPersonId?: string | null;
  dueOn?: string | null;
  ref?: string | null;
  link?: string | null;
  note?: string | null;
}

export interface ProgressInput {
  state?: ActionState | null;
  note?: string | null;
  link?: string | null;
}
