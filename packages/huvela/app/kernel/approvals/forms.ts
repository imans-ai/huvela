/**
 * The pure part of the approvals screens: what the routes answer (client code never imports server
 * types, ADR 0010), the form states and how they become route input, the client schemas of the same
 * shape as the routes', and how a rule or a stage is put into words. No Nuxt or Vue runtime import.
 */
import { z } from 'zod';

export const CASE_STATES = ['pending', 'returned', 'approved', 'rejected', 'withdrawn', 'expired', 'cancelled'] as const;
export type CaseState = (typeof CASE_STATES)[number];
/**
 * The segments the cases page's bar counts and filters by, disjoint so they add up: open (pending or
 * returned, neither blocked nor overdue), blocked, overdue, and closed since the first of the month.
 */
export const CASE_SEGMENTS = ['open', 'blocked', 'overdue', 'closed_this_month'] as const;
export type CaseSegment = (typeof CASE_SEGMENTS)[number];
export type CaseCounts = Readonly<Record<CaseSegment, number>>;
export const CASE_FILTERS = ['pending', 'open', 'blocked', 'overdue', 'returned', 'closed_this_month', 'approved', 'rejected', 'withdrawn', 'expired', 'cancelled'] as const;
export type CaseFilter = (typeof CASE_FILTERS)[number];

/** How each segment is drawn besides its label and count: its tone and, for those that ask for action, a pattern. */
export const SEGMENT_LOOK: Readonly<Record<CaseSegment, { readonly tone: 'chart-1' | 'chart-2' | 'chart-4' | 'chart-7'; readonly pattern?: 'stripes' | 'dots' }>> = {
  open: { tone: 'chart-1' },
  blocked: { tone: 'chart-2', pattern: 'stripes' },
  overdue: { tone: 'chart-7', pattern: 'dots' },
  closed_this_month: { tone: 'chart-4' },
};

/** The segment a list filter is, if it is one. */
export const segmentOf = (filter: CaseFilter | null): CaseSegment | null =>
  (filter !== null && (CASE_SEGMENTS as readonly string[]).includes(filter) ? filter as CaseSegment : null);
export type Outcome = 'approved' | 'rejected' | 'returned';
export type ActedAs = 'approver' | 'substitute' | 'sole_authority';
export type StepKind = 'approver' | 'fallback' | 'escalation' | 'sole_authority' | 'reassigned';
export type StepState = 'pending' | 'approved' | 'rejected' | 'returned' | 'not_needed' | 'superseded' | 'removed' | 'withdrawn';
export type FactType = 'number' | 'text' | 'boolean' | 'date' | 'code' | 'legal_entity' | 'relationship' | 'unit';
export const CONDITION_OPERATORS = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'in', 'present', 'absent'] as const;
export type ConditionOperator = (typeof CONDITION_OPERATORS)[number];
export const RULE_KINDS = ['line_manager', 'line_manager_of_fact', 'unit_head', 'profile_holders', 'person'] as const;
export type RuleKind = (typeof RULE_KINDS)[number];
export const QUORUM_KINDS = ['all', 'any', 'n'] as const;
export type QuorumKind = (typeof QUORUM_KINDS)[number];

export type FactValue = string | number | boolean | null;

export type ApproverRule
  = | { readonly kind: 'line_manager'; readonly level: number }
    | { readonly kind: 'line_manager_of_fact'; readonly fact: string; readonly level: number }
    | { readonly kind: 'unit_head'; readonly unitFact?: string | null; readonly onFact?: string | null }
    | { readonly kind: 'profile_holders'; readonly profile: string; readonly scopeFact?: string | null; readonly dataClass?: string | null }
    | { readonly kind: 'person'; readonly personId: string };

export type Quorum = { readonly kind: 'all' } | { readonly kind: 'any' } | { readonly kind: 'n'; readonly count: number };

export interface Condition {
  readonly fact: string;
  readonly operator: ConditionOperator;
  readonly value?: FactValue | readonly FactValue[];
}

export interface DueRule {
  readonly amount: number;
  readonly unit: 'business_days' | 'calendar_days';
}

export interface StageDefinition {
  readonly key: string;
  readonly label?: string | null;
  readonly approvers: readonly ApproverRule[];
  readonly quorum: Quorum;
  readonly conditions?: readonly Condition[];
  readonly due?: DueRule | null;
  readonly reminders?: readonly number[];
  readonly escalation?: ApproverRule | null;
  readonly requiredBy?: string | null;
}

export interface RouteDefinition {
  readonly stages: readonly StageDefinition[];
  readonly fallback: ApproverRule;
  readonly expiry?: DueRule | null;
}

/** `GET /api/huvela/ui/approvals/mine` (one item). */
export interface PendingApprovalRow {
  readonly stepId: string;
  readonly caseId: string;
  readonly requestType: string;
  readonly requestLabelKey: string;
  readonly subject: { readonly kind: string; readonly id: string };
  readonly stageKey: string;
  readonly stageLabel: string | null;
  readonly kind: StepKind;
  readonly onBehalfOf: { readonly personId: string; readonly name: string | null } | null;
  readonly requesterName: string | null;
  readonly activatedAt: string;
  readonly dueOn: string | null;
  readonly overdue: boolean;
  readonly link: string;
  readonly version: number;
}

interface Named {
  readonly personId: string | null;
  readonly userId: string | null;
  readonly name: string | null;
}

export interface TrailStep {
  readonly id: string;
  readonly round: number;
  readonly stageIndex: number;
  readonly stageKey: string;
  readonly seat: number;
  readonly seatKind: 'seat' | 'fallback' | 'escalation';
  readonly kind: StepKind;
  readonly state: StepState;
  readonly approver: Named;
  readonly activatedAt: string;
  readonly dueOn: string | null;
  /** Still pending after its due date. */
  readonly overdue: boolean;
}

export interface TrailDecision {
  readonly id: string;
  readonly stepId: string;
  readonly round: number;
  readonly outcome: Outcome;
  readonly comment: string | null;
  readonly actedAs: ActedAs;
  readonly actor: Named;
  readonly onBehalfOf: { readonly personId: string; readonly name: string | null } | null;
  readonly revision: string;
  readonly caseVersion: number;
  readonly decidedAt: string;
  readonly superseded: boolean;
}

/** `GET /api/huvela/ui/approvals/cases/[caseId]`. */
export interface CaseTrail {
  readonly id: string;
  readonly requestType: string;
  readonly requestLabelKey: string;
  readonly subject: { readonly kind: string; readonly id: string };
  readonly requestLink: string | null;
  readonly members: readonly string[] | null;
  readonly revision: string;
  readonly facts: Readonly<Record<string, FactValue>>;
  readonly presentedFacts?: Readonly<Record<string, string | readonly string[] | null>>;
  readonly state: CaseState;
  readonly round: number;
  readonly stageIndex: number | null;
  readonly blocked: boolean;
  readonly route: RouteDefinition;
  readonly requester: { readonly personId: string | null; readonly name: string | null };
  /** Whether the case keeps some persons from deciding it (never who). */
  readonly personsExcluded: boolean;
  readonly openedAt: string;
  readonly resolvedAt: string | null;
  readonly expiresOn: string | null;
  readonly version: number;
  readonly steps: readonly TrailStep[];
  readonly decisions: readonly TrailDecision[];
  readonly viewer: {
    readonly decide: null | { readonly stepId: string; readonly actedAs: ActedAs; readonly onBehalfOfName: string | null };
    readonly withdraw: boolean;
    readonly reassign: boolean;
  };
}

/** `GET /api/huvela/ui/approvals/cases` (one item). */
export interface CaseRow {
  readonly id: string;
  readonly requestType: string;
  readonly requestLabelKey: string;
  readonly state: CaseState;
  readonly blocked: boolean;
  readonly stageKey: string | null;
  readonly round: number;
  readonly requesterName: string | null;
  readonly openedAt: string;
  readonly resolvedAt: string | null;
}

export interface RouteVersionRow {
  readonly id: string;
  readonly number: number;
  readonly name: string | null;
  readonly priority: number;
  readonly conditions: readonly Condition[];
  readonly definition: RouteDefinition;
  readonly retired: boolean;
  readonly note: string | null;
  readonly publishedBy: string | null;
  readonly publishedAt: string;
}

/** `GET /api/huvela/ui/approvals/routes` (one item). */
export interface RequestTypeRoutes {
  readonly key: string;
  readonly labelKey: string;
  readonly batch: boolean;
  readonly facts: Readonly<Record<string, FactType>>;
  readonly defaultRoute: RouteDefinition;
  readonly requiredStages: readonly { readonly pack: string; readonly key: string }[];
  readonly variants: readonly { readonly variant: string; readonly version: number; readonly versions: readonly RouteVersionRow[] }[];
}

/** `GET /api/huvela/ui/approvals/substitutes` (one item). */
export interface SubstituteRow {
  readonly id: string;
  readonly approverPersonId: string;
  readonly approverName: string | null;
  readonly substitutePersonId: string;
  readonly substituteName: string | null;
  readonly from: string;
  readonly to: string;
  readonly requestTypes: readonly string[] | null;
  readonly reason: string | null;
  readonly state: 'scheduled' | 'in_force' | 'past' | 'ended';
  readonly version: number;
}

/** One away period, as `GET /api/huvela/ui/approvals/away` answers it: one Substitute for every kind of request. */
export interface AwayRow {
  readonly id: string;
  readonly substitutePersonId: string;
  readonly substituteName: string | null;
  readonly from: string;
  readonly to: string;
  readonly reason: string | null;
  readonly state: 'scheduled' | 'in_force';
  readonly version: number;
}

/** `GET /api/huvela/ui/approvals/away`. */
export interface MyAwayResponse {
  readonly away: AwayRow | null;
}

/** `GET /api/huvela/ui/approvals/people` (one item). */
export interface PersonMatch {
  readonly personId: string;
  readonly relationshipId: string | null;
  readonly displayName: string;
}

/** What a command answers. */
export interface CaseStatus {
  readonly caseId: string;
  readonly state: CaseState;
  readonly round: number;
  readonly stageIndex: number | null;
  readonly blocked: boolean;
  readonly version: number;
}

type Translate = (key: string, params?: Record<string, unknown>) => string;

/** A stage's name: a copy key for a route in code, the administrator's words otherwise, else its key. */
export function stageName(stage: Pick<StageDefinition, 'key' | 'label'> | undefined, t: Translate): string {
  if (!stage) return '';
  if (stage.label && stage.label.startsWith('huvela.')) return t(stage.label);
  return stage.label?.trim() || stage.key;
}

/** A word made of a code: `safety_equipment` is shown as "Safety equipment" where no copy exists. */
const humanise = (code: string) => code.charAt(0).toUpperCase() + code.slice(1).replace(/_/g, ' ');

/**
 * What a case fact is called: the copy at `huvela.approvals.facts.<fact>` (a Request Type's area adds
 * its facts there), else the code in words. `has` says whether a copy key exists.
 */
export function factName(fact: string, t: Translate, has: (key: string) => boolean): string {
  const key = `huvela.approvals.facts.${fact}`;
  return has(key) ? t(key) : humanise(fact);
}

/** A fact's value in words: the copy at `huvela.approvals.fact_values.<value>` for a code, else the value as it is. */
export function factValue(value: unknown, t: Translate, has: (key: string) => boolean): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return t(value ? 'huvela.approvals.fact_values.yes' : 'huvela.approvals.fact_values.no');
  if (typeof value !== 'string' || !/^[a-z][a-z0-9_]*$/.test(value)) return String(value);
  const key = `huvela.approvals.fact_values.${value}`;
  return has(key) ? t(key) : humanise(value);
}

/** An approver rule in words. */
export function ruleText(rule: ApproverRule, t: Translate, names: { profile?: (key: string) => string; fact?: (key: string) => string } = {}): string {
  switch (rule.kind) {
    case 'line_manager':
      return t('huvela.approvals.rules.line_manager', { level: rule.level });
    case 'line_manager_of_fact':
      return t('huvela.approvals.rules.line_manager_of_fact', { level: rule.level, fact: names.fact ? names.fact(rule.fact) : rule.fact });
    case 'unit_head':
      return rule.unitFact
        ? t('huvela.approvals.rules.unit_head_of_fact', { fact: names.fact ? names.fact(rule.unitFact) : rule.unitFact })
        : t('huvela.approvals.rules.unit_head');
    case 'person':
      return t('huvela.approvals.rules.person');
    case 'profile_holders':
      return t(rule.scopeFact ? 'huvela.approvals.rules.profile_holders_scoped' : 'huvela.approvals.rules.profile_holders', {
        profile: names.profile ? names.profile(rule.profile) : rule.profile,
        fact: rule.scopeFact ? (names.fact ? names.fact(rule.scopeFact) : rule.scopeFact) : '',
      });
  }
}

/** A quorum in words. */
export function quorumText(quorum: Quorum, t: Translate): string {
  return quorum.kind === 'n' ? t('huvela.approvals.quorum.n', { count: quorum.count }) : t(`huvela.approvals.quorum.${quorum.kind}`);
}

// ---------------------------------------------------------------------------------------------
// Forms

export const decideSchema = z.object({
  comment: z.string().max(2000),
  statement: z.string().max(2000),
});
export type DecideState = z.infer<typeof decideSchema>;

export const substituteSchema = z.object({
  approverPersonId: z.string(),
  substitutePersonId: z.string().min(1),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  requestTypes: z.array(z.string()),
  reason: z.string().max(500),
}).refine(state => state.to >= state.from, { path: ['to'], message: 'huvela.approvals.errors.period' });
export type SubstituteState = z.infer<typeof substituteSchema>;

export function substituteInput(state: SubstituteState) {
  return {
    approverPersonId: state.approverPersonId || null,
    substitutePersonId: state.substitutePersonId,
    from: state.from,
    to: state.to,
    requestTypes: state.requestTypes.length > 0 ? state.requestTypes : null,
    reason: state.reason.trim() || null,
  };
}

export const awaySchema = z.object({
  substitutePersonId: z.string().min(1),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reason: z.string().max(500),
}).refine(state => state.to >= state.from, { path: ['to'], message: 'huvela.approvals.errors.period' });
export type AwayState = z.infer<typeof awaySchema>;

export function awayInput(state: AwayState) {
  return {
    substitutePersonId: state.substitutePersonId,
    from: state.from,
    to: state.to,
    reason: state.reason.trim() || null,
  };
}

/** One approver rule as the route editor edits it: every field present, the kind deciding which apply. */
export interface RuleState {
  kind: RuleKind;
  level: number;
  /** The `relationship` fact a "line manager of a fact" rule reads. */
  fact: string;
  /** The `unit` fact a Unit Head rule reads, or `SUBJECT_SCOPE` for the subject's units. */
  unitFact: string;
  /** The `date` fact a Unit Head rule reads the head on, or `SUBJECT_SCOPE` for the day asked. */
  onFact: string;
  profile: string;
  scopeFact: string;
  dataClass: string;
  personId: string;
}

export interface ConditionState {
  fact: string;
  operator: ConditionOperator;
  value: string;
}

export interface StageState {
  key: string;
  label: string;
  approvers: RuleState[];
  quorum: QuorumKind;
  count: number;
  conditions: ConditionState[];
  /** 0: no due rule. */
  dueDays: number;
  dueUnit: 'business_days' | 'calendar_days';
  /** 0: no reminder. */
  reminder: number;
  escalate: boolean;
  escalation: RuleState;
  requiredBy: string;
}

export interface RouteState {
  name: string;
  priority: number;
  note: string;
  retired: boolean;
  conditions: ConditionState[];
  stages: StageState[];
  fallback: RuleState;
  /** 0: the case never expires. */
  expiryDays: number;
}

/** The scope choice that means "the request's own Legal Entity" (a select item cannot have an empty value). */
export const SUBJECT_SCOPE = '_subject';

export const emptyRule = (): RuleState => ({ kind: 'line_manager', level: 1, fact: '', unitFact: SUBJECT_SCOPE, onFact: SUBJECT_SCOPE, profile: '', scopeFact: SUBJECT_SCOPE, dataClass: '', personId: '' });

export const emptyStage = (index: number): StageState => ({
  key: `stage_${index + 1}`,
  label: '',
  approvers: [emptyRule()],
  quorum: 'all',
  count: 1,
  conditions: [],
  dueDays: 0,
  dueUnit: 'business_days',
  reminder: 0,
  escalate: false,
  escalation: { ...emptyRule(), level: 2 },
  requiredBy: '',
});

function ruleState(rule: ApproverRule): RuleState {
  const base = emptyRule();
  switch (rule.kind) {
    case 'line_manager': return { ...base, kind: rule.kind, level: rule.level };
    case 'line_manager_of_fact': return { ...base, kind: rule.kind, fact: rule.fact, level: rule.level };
    case 'unit_head': return { ...base, kind: rule.kind, unitFact: rule.unitFact ?? SUBJECT_SCOPE, onFact: rule.onFact ?? SUBJECT_SCOPE };
    case 'person': return { ...base, kind: rule.kind, personId: rule.personId };
    case 'profile_holders': return { ...base, kind: rule.kind, profile: rule.profile, scopeFact: rule.scopeFact ?? SUBJECT_SCOPE, dataClass: rule.dataClass ?? '' };
  }
}

function conditionState(condition: Condition): ConditionState {
  const value = Array.isArray(condition.value) ? condition.value.join(', ') : condition.value === undefined || condition.value === null ? '' : String(condition.value);
  return { fact: condition.fact, operator: condition.operator, value };
}

/** The editor's state for a route to start from (the latest version of a variant, or the default route), in words a stage label can hold. */
export function routeState(route: RouteDefinition, start: { name?: string | null; priority?: number; conditions?: readonly Condition[]; note?: string | null; retired?: boolean } = {}, t?: Translate): RouteState {
  return {
    name: start.name ?? '',
    priority: start.priority ?? 100,
    note: start.note ?? '',
    retired: start.retired ?? false,
    conditions: (start.conditions ?? []).map(conditionState),
    stages: route.stages.map((stage, index) => ({
      ...emptyStage(index),
      key: stage.key,
      label: t ? stageName(stage, t) : stage.label ?? '',
      approvers: stage.approvers.map(ruleState),
      quorum: stage.quorum.kind,
      count: stage.quorum.kind === 'n' ? stage.quorum.count : 1,
      conditions: (stage.conditions ?? []).map(conditionState),
      dueDays: stage.due?.amount ?? 0,
      dueUnit: stage.due?.unit ?? 'business_days',
      reminder: stage.reminders?.[0] ?? 0,
      escalate: Boolean(stage.escalation),
      escalation: stage.escalation ? ruleState(stage.escalation) : { ...emptyRule(), level: 2 },
      requiredBy: stage.requiredBy ?? '',
    })),
    fallback: ruleState(route.fallback),
    expiryDays: route.expiry?.amount ?? 0,
  };
}

function ruleOf(state: RuleState): ApproverRule {
  switch (state.kind) {
    case 'line_manager': return { kind: 'line_manager', level: Number(state.level) || 1 };
    case 'line_manager_of_fact': return { kind: 'line_manager_of_fact', fact: state.fact, level: Number(state.level) || 1 };
    case 'unit_head': {
      const unitFact = state.unitFact && state.unitFact !== SUBJECT_SCOPE ? state.unitFact : null;
      const onFact = state.onFact && state.onFact !== SUBJECT_SCOPE ? state.onFact : null;
      return unitFact ? { kind: 'unit_head', unitFact, ...(onFact ? { onFact } : {}) } : { kind: 'unit_head' };
    }
    case 'person': return { kind: 'person', personId: state.personId };
    case 'profile_holders': {
      const scopeFact = state.scopeFact && state.scopeFact !== SUBJECT_SCOPE ? state.scopeFact : null;
      return { kind: 'profile_holders', profile: state.profile, scopeFact, dataClass: state.dataClass || null };
    }
  }
}

/** A condition's typed value, read from what was typed for a fact of this type. */
function valueOf(state: ConditionState, type: FactType | undefined): FactValue | FactValue[] | undefined {
  if (state.operator === 'present' || state.operator === 'absent') return undefined;
  const one = (text: string): FactValue => {
    const trimmed = text.trim();
    if (type === 'number') return trimmed === '' ? null : Number(trimmed);
    if (type === 'boolean') return trimmed === 'true';
    return trimmed;
  };
  return state.operator === 'in' ? state.value.split(',').map(one) : one(state.value);
}

function conditionOf(state: ConditionState, facts: Readonly<Record<string, FactType>>): Condition {
  const value = valueOf(state, facts[state.fact]);
  return value === undefined ? { fact: state.fact, operator: state.operator } : { fact: state.fact, operator: state.operator, value };
}

/** One stage of the editor's state as the route input has it. */
export function stageDefinitionOf(stage: StageState, facts: Readonly<Record<string, FactType>>) {
  return {
    key: stage.key.trim(),
    label: stage.label.trim() || null,
    approvers: stage.approvers.map(ruleOf),
    quorum: stage.quorum === 'n' ? { kind: 'n' as const, count: Number(stage.count) || 1 } : { kind: stage.quorum },
    conditions: stage.conditions.map(item => conditionOf(item, facts)),
    due: stage.dueDays ? { amount: Number(stage.dueDays), unit: stage.dueUnit } : null,
    reminders: stage.reminder ? [Number(stage.reminder)] : [],
    escalation: stage.escalate ? ruleOf(stage.escalation) : null,
    requiredBy: stage.requiredBy || null,
  };
}

/** The route input of the editor's state. */
export function publishInput(requestType: string, variant: string | null, state: RouteState, facts: Readonly<Record<string, FactType>>) {
  return {
    requestType,
    variant,
    name: state.name.trim(),
    priority: Number(state.priority) || 0,
    note: state.note.trim() || null,
    retired: state.retired,
    conditions: state.conditions.map(item => conditionOf(item, facts)),
    definition: {
      stages: state.stages.map(stage => stageDefinitionOf(stage, facts)),
      fallback: ruleOf(state.fallback),
      expiry: state.expiryDays ? { amount: Number(state.expiryDays), unit: 'calendar_days' as const } : null,
    },
  };
}

/** What the route editor checks before sending; the server checks the whole route when it is published. */
export const routeSchema = z.object({
  name: z.string().trim().min(1).max(120),
  priority: z.coerce.number().int().min(0).max(10_000),
});
