/**
 * The pure part of the goal screens: what the routes under `/api/huvela/ui/goals` answer (client
 * code never imports server types, ADR 0010), how a card reads (progress shown only when measured,
 * never turned into a number when it is not), the goal form's state with its route inputs and a
 * client schema of the same shape, and where a refusal lands on it. No Nuxt or Vue runtime import.
 */
import { z } from 'zod';
import type { CyclePhase, CycleView } from '../cycles/model';

export type OwnerKind = 'organization' | 'org_unit' | 'relationship';
export type GoalState = 'draft' | 'proposed' | 'active' | 'closed' | 'cancelled';
export type Visibility = 'organization' | 'restricted' | 'confidential';
export type Ambition = 'committed' | 'aspirational';
export type KeyResultKind = 'number' | 'percentage' | 'currency' | 'milestone' | 'binary';
export type Direction = 'increase' | 'decrease' | 'maintain';
export type Bound = 'at_least' | 'at_most' | 'within';
export type ObservationCadence = 'weekly' | 'monthly';
export type GoalStatus = 'not_reported' | 'on_track' | 'at_risk' | 'off_track';
export type Pace = 'ahead' | 'on_pace' | 'behind';
export type Preset = 'okr' | 'smart' | 'kpi_target' | 'simple';
export type SetBy = 'owner' | 'manager' | 'steward';

export const KEY_RESULT_KINDS: readonly KeyResultKind[] = ['number', 'percentage', 'currency', 'milestone', 'binary'];
export const DIRECTIONS: readonly Direction[] = ['increase', 'decrease', 'maintain'];
export const BOUNDS: readonly Bound[] = ['at_least', 'at_most', 'within'];
export const AMBITIONS: readonly Ambition[] = ['committed', 'aspirational'];
/** The visibilities the goal form offers; only the audience form also offers `confidential`. */
export const OFFERED_VISIBILITIES: readonly Visibility[] = ['restricted', 'organization'];

export interface OwnerView {
  readonly kind: OwnerKind;
  readonly unitId: string | null;
  readonly relationshipId: string | null;
  readonly personId: string | null;
  readonly label: string | null;
}

export interface PersonRef {
  readonly relationshipId: string;
  readonly personId: string | null;
  readonly name: string | null;
}

export interface Milestone {
  readonly id: string;
  readonly title: string;
  readonly dueOn: string | null;
  readonly weight: string;
}

export interface KeyResultView {
  readonly id: string;
  readonly title: string;
  readonly kind: KeyResultKind;
  readonly direction: Direction | null;
  readonly unitLabel: string | null;
  readonly currency: string | null;
  readonly startValue: string | null;
  readonly targetValue: string | null;
  readonly bound: Bound | null;
  readonly lowerValue: string | null;
  readonly upperValue: string | null;
  readonly observationCadence: ObservationCadence | null;
  readonly milestones: readonly Milestone[];
  readonly weight: string;
  readonly source: 'update' | 'indicator' | 'goal';
  readonly indicatorId?: string | null;
  readonly bindingMode?: 'latest' | 'sum' | 'average' | null;
  readonly sourceGoalId?: string | null;
  readonly state: 'active' | 'dropped';
  readonly measure: {
    readonly current: string | null;
    readonly attainment: number | null;
    readonly progress: number | null;
    readonly coverage: number;
    readonly pace: Pace | null;
  } | null;
  readonly reporter: PersonRef | null;
}

/** One goal in a list, in the projection the viewer gets (`full` or `colleague`). */
export interface GoalCard {
  readonly id: string;
  readonly version: number;
  readonly view: 'full' | 'colleague';
  readonly cycle: { readonly id: string; readonly name: string; readonly phase: CyclePhase };
  readonly owner: OwnerView;
  readonly accountable: PersonRef | null;
  readonly state: GoalState;
  readonly visibility: Visibility;
  readonly title: string;
  readonly description: string | null;
  readonly ambition: Ambition;
  readonly startsOn: string;
  readonly dueOn: string;
  readonly status: GoalStatus | null;
  readonly progress: { readonly value: number | null; readonly coverage: number } | null;
  readonly hasKeyResults: boolean;
  /** The date of the last Goal Update; `null` before the first, and in the colleague projection. */
  readonly lastUpdateOn: string | null;
  /** Whether the goal is Stale: no status declared for its last expected slot and the grace period. */
  readonly stale: boolean;
  readonly keyResults: readonly KeyResultView[];
}

/** The shared detail of one goal. */
export interface GoalDetail extends GoalCard {
  readonly comments: { id: string; text: string | null; createdAt: string; mayRetract: boolean; version: number }[];
  readonly initiatives: { id: string; title: string; state: 'open' | 'done' | 'dropped'; version: number; responsibleRelationshipId: string | null; dueOn: string | null }[];
  readonly mayComment: boolean;
  readonly namedViewers: { relationshipId: string; name: string | null }[];
  readonly plan: { readonly id: string; readonly version: number; readonly state: string } | null;
  readonly baseline: { readonly id: string; readonly capturedOn: string; readonly definition: Pick<DefinitionBody, 'title' | 'description' | 'keyResults'> } | null;
  readonly revisions: readonly { readonly id: string; readonly effectiveOn: string; readonly kind: 'change' | 'correction'; readonly reason: string | null }[];
  readonly acknowledgement: { readonly at: string | null; readonly disagreement: string | null; readonly canAcknowledge: boolean } | null;
  readonly preset: Preset | null;
  readonly setBy: SetBy | null;
  readonly weight: string | null;
  readonly addedAfterLock: boolean;
  readonly activatedOn: string | null;
  readonly cancelledOn: string | null;
  readonly cancelReason: string | null;
  readonly contributors: readonly { readonly relationshipId: string | null; readonly unitId: string | null; readonly label: string | null }[];
  readonly can: { readonly edit: boolean; readonly activate: boolean; readonly cancel: boolean; readonly reassign: boolean; readonly manageAudience: boolean };
}

export interface DraftableRelationship {
  readonly relationshipId: string;
  readonly legalEntityName: string;
}

/** `GET /api/huvela/ui/goals/mine`. */
export interface MyGoals {
  readonly owned: readonly GoalCard[];
  readonly involved: readonly GoalCard[];
  readonly relationships: readonly DraftableRelationship[];
  readonly cycles: readonly CycleView[];
}

// ---------------------------------------------------------------------------------------------
// How a goal reads

/**
 * The progress a card shows, as a whole percentage, or `null` when the goal is not measured (no
 * Key Result, no Reading yet, or the colleague projection hides it). Never a zero for "unknown".
 */
export function progressPercent(card: Pick<GoalCard, 'progress'>): number | null {
  const value = card.progress?.value;
  return value === null || value === undefined ? null : Math.round(value * 100);
}

/** A Key Result's progress as a whole percentage, or `null` when not measured. */
export function lineProgressPercent(line: Pick<KeyResultView, 'measure'>): number | null {
  const value = line.measure?.progress;
  return value === null || value === undefined ? null : Math.round(value * 100);
}

/** Groups cards by their owner (the Organization first, then units by name), for the phone and the collective list. */
export function groupByOwner<C extends Pick<GoalCard, 'owner'>>(cards: readonly C[]): { readonly key: string; readonly kind: OwnerKind; readonly label: string | null; readonly cards: readonly C[] }[] {
  const groups = new Map<string, { key: string; kind: OwnerKind; label: string | null; cards: C[] }>();
  for (const card of cards) {
    const key = card.owner.kind === 'organization' ? 'organization' : card.owner.unitId ?? card.owner.relationshipId ?? 'unknown';
    const group = groups.get(key) ?? { key, kind: card.owner.kind, label: card.owner.label, cards: [] };
    group.cards.push(card);
    groups.set(key, group);
  }
  const rank = (kind: OwnerKind) => (kind === 'organization' ? 0 : kind === 'org_unit' ? 1 : 2);
  return [...groups.values()].sort((a, b) => rank(a.kind) - rank(b.kind) || (a.label ?? '').localeCompare(b.label ?? ''));
}

/** The open cycles a goal may be drafted in (planning or execution), the latest start first. */
export function draftableCycles(cycles: readonly CycleView[]): CycleView[] {
  return cycles.filter(cycle => cycle.state === 'open' && cycle.phase !== 'closing' && cycle.phase !== 'closed')
    .sort((a, b) => b.startsOn.localeCompare(a.startsOn));
}

// ---------------------------------------------------------------------------------------------
// The goal form

export interface KeyResultFormState {
  source: KeyResultView['source'];
  indicatorId: string;
  sourceGoalId: string;
  bindingMode: 'latest' | 'sum' | 'average';
  id: string | null;
  title: string;
  kind: KeyResultKind;
  direction: Direction;
  unitLabel: string;
  currency: string;
  startValue: string;
  targetValue: string;
  bound: Bound;
  lowerValue: string;
  upperValue: string;
  observationCadence: ObservationCadence;
  milestones: string[];
}

export interface GoalFormState {
  cycleId: string;
  ownerKind: OwnerKind;
  unitId: string | null;
  relationshipId: string;
  accountableRelationshipId: string | null;
  title: string;
  description: string;
  ambition: Ambition;
  visibility: Visibility;
  keyResults: KeyResultFormState[];
}

const keyResultSchema = z.object({
  source: z.enum(['update', 'indicator', 'goal']),
  indicatorId: z.string(),
  sourceGoalId: z.string(),
  bindingMode: z.enum(['latest', 'sum', 'average']),
  id: z.string().nullable(),
  title: z.string().trim().min(1).max(200),
  kind: z.enum(['number', 'percentage', 'currency', 'milestone', 'binary']),
  direction: z.enum(['increase', 'decrease', 'maintain']),
  unitLabel: z.string().max(40),
  currency: z.string().max(3),
  startValue: z.string().max(40),
  targetValue: z.string().max(40),
  bound: z.enum(['at_least', 'at_most', 'within']),
  lowerValue: z.string().max(40),
  upperValue: z.string().max(40),
  observationCadence: z.enum(['weekly', 'monthly']),
  milestones: z.array(z.string().max(200)).max(20),
});

/** The client's check of the form, the route's shape; the module checks the rules and names each refused field. */
export const goalSchema = z.object({
  cycleId: z.string().min(1),
  ownerKind: z.enum(['organization', 'org_unit', 'relationship']),
  unitId: z.string().nullable(),
  relationshipId: z.string(),
  accountableRelationshipId: z.string().nullable(),
  title: z.string().trim().min(1).max(200),
  description: z.string().max(4000),
  ambition: z.enum(['committed', 'aspirational']),
  visibility: z.enum(['organization', 'restricted', 'confidential']),
  keyResults: z.array(keyResultSchema).max(10),
});

/** A new Key Result line of the form. */
export function newKeyResult(): KeyResultFormState {
  return {
    id: null,
    source: 'update',
    indicatorId: '',
    sourceGoalId: '',
    bindingMode: 'latest',
    title: '',
    kind: 'number',
    direction: 'increase',
    unitLabel: '',
    currency: '',
    startValue: '',
    targetValue: '',
    bound: 'at_least',
    lowerValue: '',
    upperValue: '',
    observationCadence: 'monthly',
    milestones: [''],
  };
}

function keyResultState(line: KeyResultView): KeyResultFormState {
  return {
    id: line.id,
    source: line.source,
    indicatorId: line.indicatorId ?? '',
    sourceGoalId: line.sourceGoalId ?? '',
    bindingMode: line.bindingMode ?? 'latest',
    title: line.title,
    kind: line.kind,
    direction: line.direction ?? 'increase',
    unitLabel: line.unitLabel ?? '',
    currency: line.currency ?? '',
    startValue: line.startValue ?? '',
    targetValue: line.targetValue ?? '',
    bound: line.bound ?? 'at_least',
    lowerValue: line.lowerValue ?? '',
    upperValue: line.upperValue ?? '',
    observationCadence: line.observationCadence ?? 'monthly',
    milestones: line.milestones.map(item => item.title),
  };
}

/** The form's state for a new goal (with what the opener knows) or an existing one. */
export function goalState(goal: GoalDetail | null, start: Partial<Pick<GoalFormState, 'cycleId' | 'ownerKind' | 'unitId' | 'relationshipId' | 'visibility'>> = {}): GoalFormState {
  return {
    cycleId: goal?.cycle.id ?? start.cycleId ?? '',
    ownerKind: goal?.owner.kind ?? start.ownerKind ?? 'relationship',
    unitId: goal?.owner.unitId ?? start.unitId ?? null,
    relationshipId: goal?.owner.relationshipId ?? start.relationshipId ?? '',
    accountableRelationshipId: goal?.accountable?.relationshipId ?? null,
    title: goal?.title ?? '',
    description: goal?.description ?? '',
    ambition: goal?.ambition ?? 'committed',
    visibility: goal?.visibility ?? start.visibility ?? 'restricted',
    keyResults: goal ? goal.keyResults.filter(line => line.state === 'active').map(keyResultState) : [],
  };
}

const blank = (text: string): string | null => (text.trim() === '' ? null : text.trim());

/** A Key Result line as the route takes it: only the fields its kind and direction use. */
function keyResultInput(line: KeyResultFormState, previous: KeyResultView | undefined) {
  const base = { ...(line.id ? { id: line.id } : {}), title: line.title.trim(), kind: line.kind };
  if (line.source === 'goal') return { ...base, kind: 'percentage' as const, source: 'goal' as const, sourceGoalId: blank(line.sourceGoalId) };
  if (line.kind === 'binary') return base;
  if (line.kind === 'milestone') {
    const kept = previous?.milestones ?? [];
    return {
      ...base,
      milestones: line.milestones.filter(title => title.trim() !== '').map((title, index) => {
        const same = kept[index];
        return same ? { id: same.id, title: title.trim(), dueOn: same.dueOn, weight: same.weight } : { title: title.trim() };
      }),
    };
  }
  const measured = {
    ...base,
    ...(line.source === 'indicator' ? { source: 'indicator' as const, indicatorId: blank(line.indicatorId), bindingMode: line.bindingMode } : {}),
    direction: line.direction,
    unitLabel: line.kind === 'number' ? blank(line.unitLabel) : null,
    currency: line.kind === 'currency' ? blank(line.currency)?.toUpperCase() ?? null : null,
  };
  if (line.direction === 'maintain') {
    return {
      ...measured,
      bound: line.bound,
      lowerValue: line.bound === 'at_most' ? null : blank(line.lowerValue),
      upperValue: line.bound === 'at_least' ? null : blank(line.upperValue),
      observationCadence: line.observationCadence,
    };
  }
  return { ...measured, startValue: blank(line.startValue), targetValue: blank(line.targetValue) };
}

export type GoalOwnerInput
  = | { readonly kind: 'organization' }
    | { readonly kind: 'org_unit'; readonly unitId: string }
    | { readonly kind: 'relationship'; readonly relationshipId: string };

/** The definition part of the form, as `editGoal` and `draftGoal` take it. */
export function definitionInput(state: GoalFormState, goal: GoalDetail | null = null) {
  return {
    title: state.title.trim(),
    description: blank(state.description),
    ambition: state.ambition,
    keyResults: state.keyResults.map(line => keyResultInput(line, goal?.keyResults.find(item => item.id === line.id))),
  };
}

export type DefinitionBody = ReturnType<typeof definitionInput>;

export interface DraftGoalBody {
  readonly cycleId: string;
  readonly owner: GoalOwnerInput;
  readonly definition: DefinitionBody;
  readonly visibility: Visibility | null;
  readonly accountableRelationshipId: string | null;
}

/** `draftGoal`'s input from the form; a person's goal takes no Accountable. */
export function draftInput(state: GoalFormState): DraftGoalBody {
  const owner: GoalOwnerInput = state.ownerKind === 'organization'
    ? { kind: 'organization' }
    : state.ownerKind === 'org_unit'
      ? { kind: 'org_unit', unitId: state.unitId ?? '' }
      : { kind: 'relationship', relationshipId: state.relationshipId };
  return {
    cycleId: state.cycleId,
    owner,
    definition: definitionInput(state),
    visibility: state.visibility,
    accountableRelationshipId: state.ownerKind === 'relationship' ? null : state.accountableRelationshipId,
  };
}

/** Where a refusal naming a route field lands on the form (`definition.keyResults.0.targetValue` → `keyResults.0.targetValue`). */
export function goalFieldOf(path: string): string | null {
  if (path === 'owner' || path === 'owner.kind') return 'ownerKind';
  if (path === 'owner.unitId') return 'unitId';
  if (path === 'owner.relationshipId') return 'relationshipId';
  if (path === 'cycleId' || path === 'visibility' || path === 'accountableRelationshipId') return path;
  if (!path.startsWith('definition.')) return null;
  const rest = path.slice('definition.'.length);
  const milestone = /^keyResults\.(\d+)\.milestones\.(\d+)/.exec(rest);
  if (milestone) return `keyResults.${milestone[1]}.milestones.${milestone[2]}`;
  const line = /^keyResults\.(\d+)\.([a-zA-Z]+)/.exec(rest);
  if (line) return `keyResults.${line[1]}.${line[2]}`;
  if (rest === 'startsOn' || rest === 'dueOn' || rest === 'weight') return null;
  return rest.split('.')[0] ?? null;
}

/** A Key Result value in the reader's locale: a currency amount, a percentage, or a number with its unit. */
export function formatMeasure(value: string | null, line: Pick<KeyResultView, 'kind' | 'currency' | 'unitLabel'>, locale: string): string {
  if (value === null) return '—';
  const number = Number(value);
  if (!Number.isFinite(number)) return value;
  if (line.kind === 'currency' && line.currency) {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: line.currency, maximumFractionDigits: 2 }).format(number);
  }
  const text = new Intl.NumberFormat(locale, { maximumFractionDigits: 4 }).format(number);
  if (line.kind === 'percentage') return `${text} %`;
  return line.unitLabel ? `${text} ${line.unitLabel}` : text;
}
