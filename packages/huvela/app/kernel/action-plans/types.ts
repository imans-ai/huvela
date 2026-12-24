/**
 * The response types of the `action-plans` routes under `/api/huvela/ui/action-plans/`, mirrored for
 * the screens (client code never imports `server/`), and the pure words and colours the components
 * show them with. Pure: no Nuxt or Vue runtime import.
 */

export const PLAN_STATES = ['draft', 'active', 'completed', 'not_pursued', 'cancelled'] as const;
export type PlanState = (typeof PLAN_STATES)[number];

export const PLAN_OUTCOMES = ['completed', 'not_pursued', 'cancelled'] as const;
export type PlanOutcome = (typeof PLAN_OUTCOMES)[number];

export const ACTION_STATES = ['open', 'done', 'dropped'] as const;
export type ActionState = (typeof ACTION_STATES)[number];

export const UPDATE_STATUSES = ['on_track', 'at_risk', 'off_track'] as const;
export type UpdateStatus = (typeof UPDATE_STATUSES)[number];

/** What the shared view lists: plans still open (default), closed ones, or both. */
export const LIST_STATUSES = ['open', 'closed', 'all'] as const;
export type ListStatus = (typeof LIST_STATUSES)[number];

/** How the viewer reaches a plan: `summary` is an action owner, who sees only their own actions. */
export type PlanAccess = 'manage' | 'view' | 'summary';

export type PlanScope
  = | { readonly kind: 'organization' }
    | { readonly kind: 'legal_entity'; readonly legalEntityId: string }
    | { readonly kind: 'unit'; readonly unitId: string; readonly legalEntityId?: string | null };

export interface PersonRef {
  readonly personId: string;
  readonly name: string | null;
}

export interface ActionView {
  readonly id: string;
  readonly title: string;
  readonly owner: PersonRef;
  readonly dueOn: string;
  readonly originalDueOn: string | null;
  readonly state: ActionState;
  readonly overdue: boolean;
  readonly dropReason: string | null;
  readonly taskDone: boolean;
  readonly mine: boolean;
  readonly version: number;
  readonly can: { readonly complete: boolean; readonly reschedule: boolean; readonly drop: boolean };
}

export interface PlanUpdateView {
  readonly id: string;
  readonly status: UpdateStatus;
  readonly note: string;
  readonly recordedAt: string;
  readonly recordedBy: PersonRef | null;
}

export interface Progress {
  readonly open: number;
  readonly overdue: number;
  readonly done: number;
  readonly dropped: number;
}

export interface PlanView {
  readonly id: string;
  readonly originKind: string;
  readonly originLabelKey: string;
  readonly originRef: string;
  readonly href: string;
  readonly title: string;
  readonly scope: PlanScope;
  readonly owner: PersonRef;
  readonly startsOn: string | null;
  readonly dueOn: string | null;
  readonly state: PlanState;
  readonly overdue: boolean;
  readonly closeReason: string | null;
  readonly version: number;
  readonly access: PlanAccess;
  readonly actions: readonly ActionView[];
  readonly updates: readonly PlanUpdateView[];
  readonly progress: Progress | null;
  readonly latestStatus: UpdateStatus | null;
  readonly can: { readonly activate: boolean; readonly addAction: boolean; readonly recordUpdate: boolean; readonly close: boolean };
}

export interface SharedRow {
  readonly key: string;
  readonly kind: 'plan' | 'summary';
  readonly id: string;
  readonly origin: string;
  readonly originLabelKey: string;
  readonly title: string;
  readonly state: string;
  readonly stateLabelKey: string;
  readonly open: boolean;
  readonly owner: PersonRef | null;
  readonly dueOn: string | null;
  readonly overdue: boolean;
  readonly progress: Progress | null;
  readonly latestStatus: UpdateStatus | null;
  readonly href: string;
  readonly access: PlanAccess | null;
}

export interface MyActionView {
  readonly id: string;
  readonly planId: string;
  readonly planTitle: string;
  readonly originLabelKey: string;
  readonly title: string;
  readonly dueOn: string;
  readonly state: ActionState;
  readonly overdue: boolean;
  readonly taskDone: boolean;
  readonly version: number;
  readonly href: string;
}

export interface PlanStatus {
  readonly planId: string;
  readonly state: PlanState;
  readonly version: number;
}

export interface ActionStatus {
  readonly actionId: string;
  readonly planId: string;
  readonly state: ActionState;
  readonly dueOn: string;
  readonly taskId: string;
  readonly version: number;
}

export interface PersonMatch {
  readonly personId: string;
  readonly displayName: string;
}

type Color = 'neutral' | 'info' | 'success' | 'warning' | 'error';

/** The badge colour of a plan's state; the label always goes with it. */
export function planStateColor(state: string): Color {
  if (state === 'active') return 'info';
  if (state === 'completed') return 'success';
  return 'neutral';
}

/** The badge colour of a Plan Update's status; the label always goes with it. */
export function updateStatusColor(status: UpdateStatus): Color {
  if (status === 'on_track') return 'success';
  if (status === 'at_risk') return 'warning';
  return 'error';
}

/** The icon that goes with a Plan Update's status, so colour never carries it alone. */
export function updateStatusIcon(status: UpdateStatus): string {
  if (status === 'on_track') return 'i-lucide-circle-check';
  if (status === 'at_risk') return 'i-lucide-triangle-alert';
  return 'i-lucide-circle-x';
}

/** Which badge an action shows: overdue before open, and whether its Task was done. */
export function actionBadge(action: Pick<ActionView, 'state' | 'overdue' | 'taskDone'>): { key: string; color: Color; icon: string } {
  if (action.state === 'done') return { key: 'done', color: 'success', icon: 'i-lucide-check' };
  if (action.state === 'dropped') return { key: 'dropped', color: 'neutral', icon: 'i-lucide-ban' };
  if (action.overdue) return { key: 'overdue', color: 'error', icon: 'i-lucide-clock-alert' };
  if (action.taskDone) return { key: 'task_done', color: 'info', icon: 'i-lucide-hourglass' };
  return { key: 'open', color: 'neutral', icon: 'i-lucide-circle' };
}

/** The share of actions done among those not dropped, in whole percent; `null` when there are none. */
export function progressPercent(progress: Progress | null): number | null {
  if (!progress) return null;
  const counted = progress.open + progress.done;
  return counted === 0 ? null : Math.round((progress.done / counted) * 100);
}
