/**
 * The closed vocabularies of goals, plans and Key Results (ADR 0110, ADR 0114). Pure.
 */

export const OWNER_KINDS = ['organization', 'org_unit', 'relationship'] as const;
export type OwnerKind = (typeof OWNER_KINDS)[number];

export const PLAN_STATES = ['open', 'submitted', 'approved', 'returned'] as const;
export type PlanState = (typeof PLAN_STATES)[number];

/** `draft → proposed → active → closed | cancelled`. */
export const GOAL_STATES = ['draft', 'proposed', 'active', 'closed', 'cancelled'] as const;
export type GoalState = (typeof GOAL_STATES)[number];

export const VISIBILITIES = ['organization', 'restricted', 'confidential'] as const;
export type Visibility = (typeof VISIBILITIES)[number];

/** Form presets: stored only so the editor reopens in the same shape. */
export const PRESETS = ['okr', 'smart', 'kpi_target', 'simple'] as const;
export type Preset = (typeof PRESETS)[number];

export const AMBITIONS = ['committed', 'aspirational'] as const;
export type Ambition = (typeof AMBITIONS)[number];

export const SET_BY = ['owner', 'manager', 'steward'] as const;
export type SetBy = (typeof SET_BY)[number];

export const KEY_RESULT_KINDS = ['number', 'percentage', 'currency', 'milestone', 'binary'] as const;
export type KeyResultKind = (typeof KEY_RESULT_KINDS)[number];

export const DIRECTIONS = ['increase', 'decrease', 'maintain'] as const;
export type Direction = (typeof DIRECTIONS)[number];

export const BOUNDS = ['at_least', 'at_most', 'within'] as const;
export type Bound = (typeof BOUNDS)[number];

export const OBSERVATION_CADENCES = ['weekly', 'monthly'] as const;
export type ObservationCadence = (typeof OBSERVATION_CADENCES)[number];

/** Where a Key Result's values come from (ADR 0112). */
export const KEY_RESULT_SOURCES = ['update', 'indicator', 'goal'] as const;
export type KeyResultSource = (typeof KEY_RESULT_SOURCES)[number];
export const BINDING_MODES = ['latest', 'sum', 'average'] as const;
export type BindingMode = (typeof BINDING_MODES)[number];

export const KEY_RESULT_STATES = ['active', 'dropped'] as const;
export type KeyResultState = (typeof KEY_RESULT_STATES)[number];

/** Declared in a Goal Update; `not_reported` before the first. */
export const GOAL_STATUSES = ['not_reported', 'on_track', 'at_risk', 'off_track'] as const;
export type GoalStatus = (typeof GOAL_STATUSES)[number];

/** One milestone of a `milestone` Key Result; its weight is a decimal string. */
export interface Milestone {
  readonly id: string;
  readonly title: string;
  readonly dueOn: string | null;
  readonly weight: string;
}
