/**
 * The tasks module's client types and pure helpers: the response shapes of the routes under
 * `/api/huvela/ui/tasks/` (mirrored, never imported from the server) and the words of owners,
 * evidence and titles. No Nuxt or Vue runtime here, so Vitest covers it under `test/client/`.
 */
type Translate = (key: string, params?: Record<string, unknown>) => string;

export const TASK_STATES = ['open', 'done', 'cancelled'] as const;
export type TaskState = (typeof TASK_STATES)[number];
export type ListState = TaskState;
export type OwnedVia = 'rule' | 'fallback' | 'none' | 'reassigned';

export type EvidenceRequirement
  = | { readonly kind: 'none' }
    | { readonly kind: 'confirmation' }
    | { readonly kind: 'document'; readonly documentType: string }
    | { readonly kind: 'questionnaire' }
    | { readonly kind: 'acceptance' };
export type EvidenceKind = EvidenceRequirement['kind'];

export type Evidence
  = | { readonly kind: 'none' }
    | { readonly kind: 'confirmation'; readonly confirmed: boolean; readonly note?: string | null }
    | { readonly kind: 'document'; readonly documentId?: string | null; readonly requestId?: string | null }
    | { readonly kind: 'questionnaire'; readonly admissionId: string }
    | { readonly kind: 'acceptance'; readonly requestId: string };

export type OwnerRule
  = | { readonly kind: 'line_manager'; readonly level: number }
    | { readonly kind: 'unit_head' }
    | { readonly kind: 'profile_holders'; readonly profile: string; readonly dataClass?: string | null }
    | { readonly kind: 'person'; readonly personId: string }
    | { readonly kind: 'participant'; readonly role: string };

export interface OwnerView {
  readonly personId: string | null;
  readonly userId: string | null;
  readonly name: string | null;
}

export interface TaskSummary {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly titleKey: string | null;
  readonly state: TaskState;
  readonly owners: readonly OwnerView[];
  readonly ownerRule: OwnerRule;
  readonly ownedVia: OwnedVia;
  readonly dueOn: string | null;
  readonly overdue: boolean;
  readonly waitingOn: readonly string[];
  readonly requirement: EvidenceRequirement;
  readonly completedAt: string | null;
  readonly completedBy: string | null;
  readonly mine: boolean;
  readonly link: string;
  readonly version: number;
}

export interface ChecklistView {
  readonly id: string;
  readonly templateKey: string;
  readonly templateName: string;
  readonly templateNameKey: string | null;
  readonly templateVersion: number;
  readonly personId: string | null;
  readonly personName: string | null;
  readonly anchor: string;
  readonly timeZone: string;
  readonly state: ListState;
  readonly startedAt: string;
  readonly closedAt: string | null;
  readonly cancelReason: string | null;
  readonly progress: { readonly done: number; readonly total: number; readonly overdue: number };
  readonly tasks: readonly TaskSummary[];
  readonly link: string;
  readonly version: number;
}

export type EvidenceCheck = { readonly ready: true } | { readonly ready: false; readonly rule: string };

export interface DocumentChoice {
  readonly documentId: string;
  readonly title: string | null;
  readonly type: string;
  readonly createdAt: string;
}

export interface TaskView extends TaskSummary {
  readonly description: string | null;
  readonly checklist: ChecklistView;
  readonly expected: { readonly evidence: Evidence; readonly status: EvidenceCheck } | null;
  readonly evidence: Evidence | null;
  readonly documentChoices: readonly DocumentChoice[];
  readonly viewer: { readonly complete: boolean; readonly reassign: boolean };
}

export interface PendingTaskRow {
  readonly taskId: string;
  readonly listId: string;
  readonly title: string;
  readonly titleKey: string | null;
  readonly templateKey: string;
  readonly templateName: string;
  readonly templateNameKey: string | null;
  readonly personName: string | null;
  readonly requirement: EvidenceKind;
  readonly dueOn: string | null;
  readonly overdue: boolean;
  readonly link: string;
  readonly version: number;
}

export interface TemplateItem {
  readonly key: string;
  readonly title: string;
  readonly titleKey?: string | null;
  readonly description?: string | null;
  readonly owner: OwnerRule;
  readonly due?: { readonly kind: string; readonly amount?: number; readonly unit?: string; readonly direction?: string } | null;
  readonly evidence: EvidenceRequirement;
  readonly dependsOn?: readonly string[];
}

export interface TemplateRow {
  readonly key: string;
  readonly latest: {
    readonly id: string;
    readonly number: number;
    readonly name: string;
    readonly nameKey: string | null;
    readonly definition: { readonly items: readonly TemplateItem[]; readonly fallback: OwnerRule };
    readonly note: string | null;
    readonly publishedAt: string;
  };
  readonly versions: readonly { readonly id: string; readonly number: number; readonly publishedAt: string; readonly note: string | null }[];
}

export interface TaskStatus {
  readonly taskId: string;
  readonly listId: string;
  readonly state: TaskState;
  readonly version: number;
  readonly listState: ListState;
}

export interface PersonMatch {
  readonly personId: string;
  readonly displayName: string;
}

/** A Task's title: its copy key's text for a template in code, else the title as written. */
export function taskTitle(task: { readonly title: string; readonly titleKey?: string | null }, t: Translate): string {
  return task.titleKey ? t(task.titleKey) : task.title;
}

/** A template's name, the same way. */
export function templateName(template: { readonly templateName?: string; readonly name?: string; readonly templateNameKey?: string | null; readonly nameKey?: string | null }, t: Translate): string {
  const key = template.templateNameKey ?? template.nameKey ?? null;
  return key ? t(key) : template.templateName ?? template.name ?? '';
}

/** An owner rule in words. */
export function ownerRuleText(rule: OwnerRule, t: Translate, names: { profile?: (key: string) => string; role?: (role: string) => string } = {}): string {
  switch (rule.kind) {
    case 'line_manager':
      return t('huvela.tasks.owner_rules.line_manager', { level: rule.level });
    case 'unit_head':
      return t('huvela.tasks.owner_rules.unit_head');
    case 'person':
      return t('huvela.tasks.owner_rules.person');
    case 'profile_holders':
      return t('huvela.tasks.owner_rules.profile_holders', { profile: names.profile ? names.profile(rule.profile) : rule.profile });
    case 'participant':
      return names.role ? names.role(rule.role) : t('huvela.tasks.owner_rules.participant');
  }
}

/** Who a Task is for: the owners' names, else the rule they came from, else "nobody yet". */
export function ownersText(task: Pick<TaskSummary, 'owners' | 'ownerRule' | 'ownedVia'>, t: Translate, names: { profile?: (key: string) => string; role?: (role: string) => string } = {}): string {
  if (task.owners.length === 0) return t('huvela.tasks.owners.nobody');
  const named = task.owners.flatMap(owner => (owner.name ? [owner.name] : []));
  if (named.length === task.owners.length) return named.join(', ');
  if (task.ownedVia === 'fallback') return t('huvela.tasks.owners.fallback');
  return ownerRuleText(task.ownerRule, t, names);
}

/** What the evidence form holds. */
export interface EvidenceState {
  confirmed: boolean;
  note: string;
  documentId: string | null;
}

/**
 * The evidence to send for a requirement from the form: `null` sends nothing (a Task needing none,
 * or one whose evidence the area linked, which the server uses), `undefined` means the form is not
 * complete yet.
 */
export function evidenceToSend(requirement: EvidenceRequirement, state: EvidenceState, linked: boolean): Evidence | null | undefined {
  if (requirement.kind === 'none' || linked) return null;
  switch (requirement.kind) {
    case 'confirmation':
      return state.confirmed ? { kind: 'confirmation', confirmed: true, note: state.note.trim() || null } : undefined;
    case 'document':
      return state.documentId ? { kind: 'document', documentId: state.documentId } : undefined;
    default:
      return undefined;
  }
}

/** The share of a Checklist done, 0 to 100. */
export function progressPercent(progress: { readonly done: number; readonly total: number }): number {
  return progress.total === 0 ? 0 : Math.round((progress.done / progress.total) * 100);
}

type BadgeColor = 'neutral' | 'info' | 'success' | 'warning' | 'error';

/** The badge of a Task: overdue first, then waiting, then its state. */
export function taskBadge(task: Pick<TaskSummary, 'state' | 'overdue' | 'waitingOn'>): { readonly key: string; readonly color: BadgeColor } {
  if (task.state === 'open' && task.overdue) return { key: 'overdue', color: 'error' };
  if (task.state === 'open' && task.waitingOn.length > 0) return { key: 'waiting', color: 'neutral' };
  if (task.state === 'open') return { key: 'open', color: 'info' };
  return task.state === 'done' ? { key: 'done', color: 'success' } : { key: 'cancelled', color: 'neutral' };
}

/** A template item's deadline relative to the anchor, in words. */
export function dueRuleText(due: TemplateItem['due'], t: Translate): string {
  if (!due) return t('huvela.tasks.due_rules.none');
  if (due.kind !== 'relative' || due.amount === undefined) return t('huvela.tasks.due_rules.calendar_rule');
  if (due.amount === 0) return t('huvela.tasks.due_rules.on_anchor');
  const unit = due.unit === 'business_days' ? 'business_days' : 'calendar_days';
  return t(`huvela.tasks.due_rules.${unit}_${due.direction === 'before' ? 'before' : 'after'}`, { count: due.amount });
}
