/**
 * The pure part of the Goal Cycle screens: what the routes under `/api/huvela/ui/goals/cycles`
 * answer (client code never imports server types, ADR 0010), the cycle form's state with its route
 * input and a client schema of the same shape. No Nuxt or Vue runtime import.
 */
import { z } from 'zod';

export type CycleScopeKind = 'organization' | 'org_unit' | 'legal_entity';
export type CycleState = 'open' | 'closed';
export type CyclePhase = 'planning' | 'execution' | 'closing' | 'closed';
export type ApprovalMode = 'none' | 'on_activation' | 'on_activation_and_change';
export type UpdateCadence = 'weekly' | 'biweekly' | 'monthly' | 'none';
export type PersonVisibilityDefault = 'restricted' | 'organization';

export const CYCLE_PHASES: readonly CyclePhase[] = ['planning', 'execution', 'closing', 'closed'];
export const APPROVAL_MODES: readonly ApprovalMode[] = ['none', 'on_activation', 'on_activation_and_change'];
export const UPDATE_CADENCES: readonly UpdateCadence[] = ['weekly', 'biweekly', 'monthly', 'none'];
export const PERSON_VISIBILITIES: readonly PersonVisibilityDefault[] = ['restricted', 'organization'];

export interface CycleSettings {
  readonly approval: ApprovalMode;
  readonly goalWeights: boolean;
  readonly updateCadence: UpdateCadence;
  readonly graceDays: number;
  readonly notifyManagerOfStale: boolean;
  readonly secondAssessment: 'required' | 'optional';
  readonly managerDeclaresStatus: boolean;
  readonly personGoalVisibility: PersonVisibilityDefault;
  readonly lateGoals: 'allow' | 'steward_only';
  readonly organizationReviewerRelationshipId: string | null;
}

/** One Goal Cycle with its phase today, in its own time zone. */
export interface CycleView {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly startsOn: string;
  readonly endsOn: string;
  readonly parentId: string | null;
  readonly parentName: string | null;
  readonly scope: { readonly kind: CycleScopeKind; readonly unitId: string | null; readonly legalEntityId: string | null; readonly label: string | null };
  readonly timeZone: string;
  readonly planLockOn: string;
  readonly closingOpensOn: string;
  readonly settings: CycleSettings;
  readonly state: CycleState;
  readonly phase: CyclePhase;
  readonly version: number;
}

/** The milestones of a cycle on its date line, in order, for the phase line. */
export function cycleMilestones(cycle: Pick<CycleView, 'startsOn' | 'planLockOn' | 'closingOpensOn' | 'endsOn'>): readonly { readonly key: 'starts' | 'plan_lock' | 'closing_opens' | 'ends'; readonly on: string }[] {
  return [
    { key: 'starts', on: cycle.startsOn },
    { key: 'plan_lock', on: cycle.planLockOn },
    { key: 'closing_opens', on: cycle.closingOpensOn },
    { key: 'ends', on: cycle.endsOn },
  ];
}

/** The open cycles first (the latest start first), then the closed ones. */
export function sortCycles(cycles: readonly CycleView[]): CycleView[] {
  return [...cycles].sort((a, b) => (a.state === b.state ? b.startsOn.localeCompare(a.startsOn) || a.name.localeCompare(b.name) : a.state === 'open' ? -1 : 1));
}

/** The cycle a goal list opens on: the latest open Organization-wide cycle with no parent, else the latest open one. */
export function defaultCycle(cycles: readonly CycleView[]): CycleView | null {
  const open = sortCycles(cycles).filter(cycle => cycle.state === 'open');
  return open.find(cycle => cycle.parentId === null && cycle.scope.kind === 'organization') ?? open[0] ?? null;
}

// ---------------------------------------------------------------------------------------------
// The cycle form

export interface CycleFormState {
  code: string;
  name: string;
  startsOn: string;
  endsOn: string;
  planLockOn: string;
  closingOpensOn: string;
  parentId: string;
  scopeKind: CycleScopeKind;
  scopeUnitId: string | null;
  scopeLegalEntityId: string;
  timeZone: string;
  approval: ApprovalMode;
  goalWeights: boolean;
  updateCadence: UpdateCadence;
  graceDays: number;
  personGoalVisibility: PersonVisibilityDefault;
}

/** The parent choice "none" (a select item cannot hold an empty value). */
export const NO_PARENT = 'none';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The client's check of the form, the route's shape; the module checks the rules and names each refused field. */
export const cycleSchema = z.object({
  code: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(120),
  startsOn: z.string().regex(DATE),
  endsOn: z.string().regex(DATE),
  planLockOn: z.string().regex(DATE),
  closingOpensOn: z.string().regex(DATE),
  parentId: z.string().min(1),
  scopeKind: z.enum(['organization', 'org_unit', 'legal_entity']),
  scopeUnitId: z.string().nullable(),
  scopeLegalEntityId: z.string(),
  timeZone: z.string().min(1),
  approval: z.enum(['none', 'on_activation', 'on_activation_and_change']),
  goalWeights: z.boolean(),
  updateCadence: z.enum(['weekly', 'biweekly', 'monthly', 'none']),
  graceDays: z.number().int().min(0).max(30),
  personGoalVisibility: z.enum(['restricted', 'organization']),
});

/** The form's state for a new cycle (in the browser's time zone) or an existing one. */
export function cycleState(cycle: CycleView | null, fallback: { readonly timeZone: string }): CycleFormState {
  return {
    code: cycle?.code ?? '',
    name: cycle?.name ?? '',
    startsOn: cycle?.startsOn ?? '',
    endsOn: cycle?.endsOn ?? '',
    planLockOn: cycle?.planLockOn ?? '',
    closingOpensOn: cycle?.closingOpensOn ?? '',
    parentId: cycle?.parentId ?? NO_PARENT,
    scopeKind: cycle?.scope.kind ?? 'organization',
    scopeUnitId: cycle?.scope.unitId ?? null,
    scopeLegalEntityId: cycle?.scope.legalEntityId ?? '',
    timeZone: cycle?.timeZone ?? fallback.timeZone,
    approval: cycle?.settings.approval ?? 'none',
    goalWeights: cycle?.settings.goalWeights ?? false,
    updateCadence: cycle?.settings.updateCadence ?? 'biweekly',
    graceDays: cycle?.settings.graceDays ?? 3,
    personGoalVisibility: cycle?.settings.personGoalVisibility ?? 'restricted',
  };
}

export type CycleScopeInput
  = | { readonly kind: 'organization' }
    | { readonly kind: 'org_unit'; readonly unitId: string }
    | { readonly kind: 'legal_entity'; readonly legalEntityId: string };

export interface SaveCycleBody {
  readonly code: string;
  readonly name: string;
  readonly startsOn: string;
  readonly endsOn: string;
  readonly planLockOn: string;
  readonly closingOpensOn: string;
  readonly parentId: string | null;
  readonly scope: CycleScopeInput;
  readonly timeZone: string;
  readonly settings: Pick<CycleSettings, 'approval' | 'goalWeights' | 'updateCadence' | 'graceDays' | 'personGoalVisibility'>;
}

function scopeOf(state: CycleFormState): CycleScopeInput {
  if (state.scopeKind === 'org_unit') return { kind: 'org_unit', unitId: state.scopeUnitId ?? '' };
  if (state.scopeKind === 'legal_entity') return { kind: 'legal_entity', legalEntityId: state.scopeLegalEntityId };
  return { kind: 'organization' };
}

/** The route's input from the form's state. */
export function cycleInput(state: CycleFormState): SaveCycleBody {
  return {
    code: state.code.trim(),
    name: state.name.trim(),
    startsOn: state.startsOn,
    endsOn: state.endsOn,
    planLockOn: state.planLockOn,
    closingOpensOn: state.closingOpensOn,
    parentId: state.parentId === NO_PARENT ? null : state.parentId,
    scope: scopeOf(state),
    timeZone: state.timeZone,
    settings: {
      approval: state.approval,
      goalWeights: state.goalWeights,
      updateCadence: state.updateCadence,
      graceDays: state.graceDays,
      personGoalVisibility: state.personGoalVisibility,
    },
  };
}

/** Where a refusal naming a route field lands on the form (`scope.unitId` is the unit picker). */
export function cycleFieldOf(path: string): keyof CycleFormState | null {
  const map: Readonly<Record<string, keyof CycleFormState>> = {
    'scope.unitId': 'scopeUnitId',
    'scope.legalEntityId': 'scopeLegalEntityId',
    'scope': 'scopeKind',
    'settings.approval': 'approval',
    'settings.goalWeights': 'goalWeights',
    'settings.updateCadence': 'updateCadence',
    'settings.graceDays': 'graceDays',
    'settings.personGoalVisibility': 'personGoalVisibility',
  };
  if (map[path]) return map[path] ?? null;
  const [head] = path.split('.');
  return head && head in cycleState(null, { timeZone: 'UTC' }) ? head as keyof CycleFormState : null;
}

/**
 * Where a refusal lands: on the form fields the server named (through `fieldOf`), or in the strip
 * above the actions when it named none of them.
 */
export function placeRefusal<F extends string>(paths: readonly string[], fieldOf: (path: string) => F | null): { readonly fields: readonly F[]; readonly strip: boolean } {
  const fields = [...new Set(paths.map(fieldOf).filter((field): field is F => field !== null))];
  return { fields, strip: fields.length === 0 };
}

/** A key for one opened create form: a repeated submit of the same form creates one record. */
export function newIdempotencyKey(): string {
  return `goals:${globalThis.crypto.randomUUID()}`;
}
