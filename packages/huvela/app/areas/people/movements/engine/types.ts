/**
 * The shapes the Movement routes answer with, as the client reads them, and the pure helpers the
 * form, the lists and the Movement page share. No Nuxt, no Vue runtime.
 */

export const MOVEMENT_TYPES = ['hire', 'job_change', 'transfer', 'pay_change', 'reporting_change', 'contract_change', 'termination', 'reinstatement'] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];
export const MOVEMENT_STATES = ['draft', 'pending', 'authorized', 'applied', 'rejected', 'withdrawn', 'cancelled', 'stale'] as const;
export type MovementState = (typeof MOVEMENT_STATES)[number];

/** The types the form offers (a hire is drafted with its relationship; termination and reinstatement come later). */
export const FORM_TYPES = ['job_change', 'transfer', 'reporting_change', 'contract_change', 'pay_change'] as const satisfies readonly MovementType[];
export type FormType = (typeof FORM_TYPES)[number];
/** The types a manager may start for a report. */
export const MANAGER_TYPES = ['job_change', 'transfer', 'reporting_change'] as const satisfies readonly FormType[];

/** The Movement type table, for the steps the form shows: must (M) and may (m) groups. */
export const TYPE_GROUPS: Readonly<Record<MovementType, { readonly must: readonly string[]; readonly may: readonly string[] }>> = {
  hire: { must: ['status', 'contract_terms', 'work_setting', 'assignment', 'cost_allocation', 'reporting_line', 'base_pay', 'worktime.arrangement'], may: [] },
  job_change: { must: ['assignment'], may: ['contract_terms', 'work_setting', 'cost_allocation', 'reporting_line', 'base_pay'] },
  transfer: { must: [], may: ['work_setting', 'assignment', 'cost_allocation', 'reporting_line', 'worktime.arrangement'] },
  pay_change: { must: ['base_pay'], may: [] },
  reporting_change: { must: ['reporting_line'], may: [] },
  contract_change: { must: ['contract_terms'], may: ['work_setting', 'base_pay', 'worktime.arrangement'] },
  termination: { must: ['status'], may: [] },
  reinstatement: { must: ['status'], may: [] },
};

export const STATE_COLORS: Readonly<Record<MovementState, 'neutral' | 'info' | 'success' | 'warning' | 'error'>> = {
  draft: 'neutral',
  pending: 'info',
  authorized: 'info',
  applied: 'success',
  rejected: 'error',
  withdrawn: 'neutral',
  cancelled: 'neutral',
  stale: 'warning',
};

export interface Finding {
  readonly severity: 'error' | 'warning';
  readonly group: string;
  readonly field: readonly string[];
  readonly labelKey: string;
  readonly params?: Readonly<Record<string, string | number>>;
}

export interface ReviewFinding {
  readonly code: string;
  readonly labelKey: string;
  readonly params?: Readonly<Record<string, string | number>>;
}

export interface MovementReview {
  readonly errors: readonly ReviewFinding[];
  readonly warnings: readonly ReviewFinding[];
  readonly acceptances: readonly { readonly code: string; readonly labelKey: string; readonly blocking: boolean }[];
  readonly documents: readonly { readonly type: string; readonly labelKey: string }[];
  readonly deadlines: readonly { readonly code: string; readonly labelKey: string; readonly due: string }[];
  readonly statutory: 'supported' | 'partial' | 'unsupported';
}

/** A piece of a value in words: a name, a copy key with its parameters, or a date to format. */
export type PreviewWord
  = | { readonly text: string }
    | { readonly key: string; readonly params?: Readonly<Record<string, string | number>> }
    | { readonly date: string };

export interface PreviewEntry {
  readonly field: string;
  readonly before: unknown;
  readonly after: unknown;
  /** The copy key of the field's name; `null` for a field of a group the server does not name. */
  readonly labelKey: string | null;
  /** The value in words; `null` when it is empty. */
  readonly beforeWords: readonly PreviewWord[] | null;
  readonly afterWords: readonly PreviewWord[] | null;
}

export interface MovementGroupView {
  readonly code: string;
  readonly labelKey: string;
  readonly dataClass: string;
  readonly after: unknown;
  readonly before: unknown;
  readonly preview: readonly PreviewEntry[];
}

export interface MovementSummary {
  readonly id: string;
  readonly relationshipId: string;
  readonly personId: string;
  readonly legalEntityId: string;
  readonly type: MovementType;
  readonly state: MovementState;
  readonly reasonCode: string | null;
  readonly reasonClass: string | null;
  readonly effectiveDate: string;
  readonly correctsMovementId: string | null;
  readonly approvalCaseId: string | null;
  readonly batchId: string | null;
  readonly groups: readonly string[];
  readonly requestedBy: string;
  readonly appliedAt: string | null;
  readonly createdAt: string;
  readonly version: number;
}

export interface MovementDetail extends MovementSummary {
  readonly groupsView: readonly MovementGroupView[];
  readonly findings: readonly Finding[];
  readonly review: MovementReview | null;
  readonly retroactive: boolean;
  readonly requestType: string;
  /** While a draft: who would decide it if it were sent now. */
  readonly approvers: RoutePreviewView | null;
  readonly pack: string | null;
  readonly recordsOnly: boolean;
}

export interface MovementListItem extends MovementSummary {
  readonly personName: string;
  readonly legalEntityName: string;
}

export interface MovementList {
  readonly items: readonly MovementListItem[];
  readonly total: number;
}

export interface MovementDocument {
  readonly id: string;
  readonly type: string;
  readonly title: string | null;
  readonly state: string;
}

export interface MovementAcceptance {
  readonly requestId: string;
  readonly documentId: string;
  readonly personId: string;
  readonly state: 'pending' | 'accepted' | 'withdrawn' | 'superseded';
  readonly acceptedAt: string | null;
}

export interface MovementPage extends MovementDetail {
  readonly personName: string;
  readonly legalEntityName: string;
  readonly documents: readonly MovementDocument[];
  readonly acceptances: readonly MovementAcceptance[];
  readonly corrections: readonly MovementSummary[];
  /** The blocking Acceptances an approved Movement waits for that nobody could ask (no document to accept). */
  readonly unaskedAcceptances: readonly { readonly code: string; readonly labelKey: string }[];
  readonly actions: {
    readonly revise: boolean;
    readonly submit: boolean;
    readonly withdraw: boolean;
    readonly cancel: boolean;
    readonly correct: boolean;
  };
}

/** What the form edits for one Movement. */
export interface MovementFormValue {
  readonly type: FormType;
  readonly effectiveDate: string;
  readonly reasonCode: string | null;
  /** The values by fact-group code, as the steps shape them. */
  readonly changes: Readonly<Record<string, unknown>>;
}

/** How the form was opened: a new Movement, a draft to revise, or a Correction of an applied one. */
export type MovementFormMode
  = | { readonly kind: 'new'; readonly relationshipId: string }
    | { readonly kind: 'revise'; readonly movement: MovementDetail }
    | { readonly kind: 'correct'; readonly movement: MovementDetail };

/** The fact-group code a Movement step edits: its id is `<group>.<fact group code>`. */
export const stepGroupCode = (stepId: string): string => stepId.slice(stepId.indexOf('.') + 1);

/** The groups a type shows as steps, must first. */
export const groupsOfType = (type: MovementType): readonly string[] => [...TYPE_GROUPS[type].must, ...TYPE_GROUPS[type].may];

/** A preview value as text: dates and codes as they come, objects joined, nothing as a dash. */
export function previewText(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (Array.isArray(value)) return value.map(item => previewText(item)).join(', ');
  if (typeof value === 'object') return Object.values(value as Record<string, unknown>).map(item => previewText(item)).join(' · ');
  return String(value);
}

/** A closed period a retroactive Movement would touch. */
export interface PeriodImpactPreview {
  readonly lockId: string;
  readonly owner: string;
  readonly kind: string;
  readonly from: string;
  /** The first day after the period. */
  readonly to: string;
  readonly groups: readonly string[];
}

/** One stage of the route a Movement would be decided under, as it resolves today. */
export interface ApprovalStagePreview {
  readonly key: string;
  readonly label: string | null;
  readonly decidedBy: 'seats' | 'fallback' | 'sole_authority' | 'blocked';
  /** How many of its approvers must approve, as the route says. */
  readonly quorum: ApprovalQuorum;
  /** `you`: the requester themselves (a stage that falls to their sole authority). */
  readonly approvers: readonly { readonly personId: string | null; readonly name: string | null; readonly you: boolean }[];
}

export type ApprovalQuorum = { readonly kind: 'all' } | { readonly kind: 'any' } | { readonly kind: 'n'; readonly count: number };

/** The route a Movement would be decided under, resolved on `asOf` (today). */
export interface RoutePreviewView {
  readonly routeName: string | null;
  readonly asOf: string;
  readonly stages: readonly ApprovalStagePreview[];
}

/** What the consequence panel shows while the form's fields change (`POST …/movements/consequence`). */
export interface MovementConsequence {
  readonly type: MovementType;
  readonly effectiveDate: string;
  readonly groupsView: readonly MovementGroupView[];
  readonly findings: readonly Finding[];
  readonly review: MovementReview | null;
  readonly retroactive: boolean;
  readonly pack: string | null;
  readonly recordsOnly: boolean;
  readonly periodImpacts: readonly PeriodImpactPreview[];
  readonly approvers: RoutePreviewView | null;
  readonly requestType: string;
}

type Translate = (key: string, params?: Record<string, unknown>) => string;

/** How a reader's words are made: the translation and the date format of the page. */
export interface PreviewCopy {
  readonly t: Translate;
  readonly date: (date: string) => string;
}

/** A field code in words when no copy names it: `functionJobId` → "Function job id". */
function humanise(field: string): string {
  const words = field.replace(/Id$/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_.]/g, ' ').trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The name of a previewed field, in the reader's language. */
export function fieldName(entry: Pick<PreviewEntry, 'field' | 'labelKey'>, t: Translate): string {
  return entry.labelKey ? t(entry.labelKey) : humanise(entry.field);
}

/** One side of a previewed field in the reader's language: its words, else the plain value. */
export function entryText(entry: PreviewEntry, side: 'before' | 'after', copy: PreviewCopy): string {
  const words = side === 'before' ? entry.beforeWords : entry.afterWords;
  if (!words) return previewText(side === 'before' ? entry.before : entry.after);
  if (words.length === 0) return '—';
  return words.map((word) => {
    if ('text' in word) return word.text;
    if ('date' in word) return copy.date(word.date);
    return copy.t(word.key, word.params ? { ...word.params } : undefined);
  }).join(', ');
}

/** Before and after of each fact group as the diff pane reads it: one row per preview field, changed when its text differs. */
export function consequenceDiff(groups: readonly MovementGroupView[], copy: PreviewCopy) {
  return groups.map(group => ({
    key: group.code,
    label: copy.t(group.labelKey),
    rows: group.preview.map((entry) => {
      const before = entryText(entry, 'before', copy);
      const after = entryText(entry, 'after', copy);
      return { label: fieldName(entry, copy.t), before, after, changed: before !== after };
    }),
  }));
}

/** The element a finding points the form at: its fact group's section, when it names one. */
export function findingTarget(finding: Pick<Finding, 'group'>): string | null {
  return finding.group === 'review' || finding.group === 'movement' ? null : `movement-group-${finding.group}`;
}
