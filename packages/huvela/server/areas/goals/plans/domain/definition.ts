/**
 * A goal's definition and its checks (ADR 0110): title, description, ambition, dates, weight and
 * the Key Result lines. Pure.
 *
 * - `number`, `percentage` and `currency` take a direction. `increase` and `decrease` take a start
 *   value and a target, different and consistent with the direction; `maintain` takes a bound
 *   (`at_least`, `at_most`, `within`, inclusive limits) and an observation cadence. `currency` takes
 *   one ISO currency code (no conversion); `number` may name its unit.
 * - `milestone` takes ordered milestones with stable ids; `binary` takes nothing.
 * - Values, limits and weights are decimal strings. A Key Result weighs 1 unless told otherwise.
 */
import { LocalDate } from '../../../../kernel/time';
import {
  AMBITIONS, type Ambition, BINDING_MODES, type BindingMode, BOUNDS, type Bound, DIRECTIONS, type Direction, KEY_RESULT_KINDS, type KeyResultKind, type KeyResultSource, type Milestone,
  OBSERVATION_CADENCES, type ObservationCadence,
} from './model';

export const TITLE_MAX = 200;
export const DESCRIPTION_MAX = 4000;
export const KEY_RESULTS_MAX = 10;
export const MILESTONES_MAX = 20;

/** A Key Result line as a form sends it; `id` names an existing line (its stable id), absent for a new one. */
export interface KeyResultInput {
  readonly id?: string | null;
  readonly title: string;
  readonly kind: KeyResultKind;
  readonly direction?: Direction | null;
  readonly unitLabel?: string | null;
  readonly currency?: string | null;
  readonly startValue?: string | null;
  readonly targetValue?: string | null;
  readonly bound?: Bound | null;
  readonly lowerValue?: string | null;
  readonly upperValue?: string | null;
  readonly observationCadence?: ObservationCadence | null;
  readonly milestones?: readonly { readonly id?: string | null; readonly title: string; readonly dueOn?: string | null; readonly weight?: string | null }[] | null;
  readonly weight?: string | null;
  readonly source?: KeyResultSource | null;
  readonly indicatorId?: string | null;
  readonly bindingMode?: BindingMode | null;
  readonly sourceGoalId?: string | null;
  readonly pace?: boolean | null;
}

export interface DefinitionInput {
  readonly title: string;
  readonly description?: string | null;
  readonly ambition?: Ambition | null;
  /** Default: the cycle's start. */
  readonly startsOn?: LocalDate | null;
  /** Default: the cycle's end. */
  readonly dueOn?: LocalDate | null;
  readonly weight?: string | null;
  readonly keyResults?: readonly KeyResultInput[] | null;
}

/** A checked Key Result line, with every field present. */
export interface KeyResultLine {
  readonly id: string | null;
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
  /** Milestone ids are given or made by the caller of `checkDefinition` (`newId`). */
  readonly milestones: readonly Milestone[];
  readonly weight: string;
  readonly pace: boolean;
  // Optional: an immutable snapshot may lack these fields.
  readonly source?: KeyResultSource;
  readonly indicatorId?: string | null;
  readonly bindingMode?: BindingMode | null;
  readonly sourceGoalId?: string | null;
}

export interface Definition {
  readonly title: string;
  readonly description: string | null;
  readonly ambition: Ambition;
  readonly startsOn: LocalDate;
  readonly dueOn: LocalDate;
  readonly weight: string | null;
  readonly keyResults: readonly KeyResultLine[];
}

export interface DefinitionProblem {
  readonly path: readonly (string | number)[];
  readonly rule: string;
}

const DECIMAL = /^-?\d{1,15}(\.\d{1,6})?$/;
const CURRENCY = /^[A-Z]{3}$/;

const text = (value: string | null | undefined): string | null => {
  const trimmed = (value ?? '').trim();
  return trimmed === '' ? null : trimmed;
};

const isDecimal = (value: string | null): value is string => value !== null && DECIMAL.test(value);
const isWeight = (value: string | null): value is string => isDecimal(value) && Number(value) > 0;

type Checked = { readonly definition: Definition; readonly problems: readonly DefinitionProblem[] } | { readonly definition: null; readonly problems: readonly DefinitionProblem[] };

function checkLine(input: KeyResultInput, index: number, newId: () => string, problems: DefinitionProblem[], allowMissingValues: boolean): KeyResultLine {
  const at = (...path: (string | number)[]) => ['keyResults', index, ...path];
  const title = text(input.title);
  if (title === null || title.length > TITLE_MAX) problems.push({ path: at('title'), rule: 'key_result_title' });
  if (!(KEY_RESULT_KINDS as readonly string[]).includes(input.kind)) problems.push({ path: at('kind'), rule: 'key_result_kind' });
  const source = input.source ?? 'update';
  const weight = text(input.weight) ?? '1';
  if (!isWeight(weight)) problems.push({ path: at('weight'), rule: 'weight' });
  const numeric = input.kind === 'number' || input.kind === 'percentage' || input.kind === 'currency';
  if ((source === 'indicator' && (!numeric || !input.indicatorId || !input.bindingMode || !BINDING_MODES.includes(input.bindingMode)))
    || (source === 'goal' && (!input.sourceGoalId || input.kind !== 'percentage'))
    || (source !== 'indicator' && (input.indicatorId || input.bindingMode)) || (source !== 'goal' && input.sourceGoalId)) {
    problems.push({ path: at('source'), rule: 'source_not_available' });
  }
  const direction = numeric && source !== 'goal' ? input.direction ?? null : null;
  let startValue: string | null = null;
  let targetValue: string | null = null;
  let bound: Bound | null = null;
  let lowerValue: string | null = null;
  let upperValue: string | null = null;
  let observationCadence: ObservationCadence | null = null;
  let milestones: Milestone[] = [];
  if (numeric && source !== 'goal') {
    if (direction === null || !(DIRECTIONS as readonly string[]).includes(direction)) problems.push({ path: at('direction'), rule: 'key_result_direction' });
    if (direction === 'increase' || direction === 'decrease') {
      startValue = text(input.startValue);
      targetValue = text(input.targetValue);
      if (!isDecimal(startValue) && (!allowMissingValues || startValue !== null)) problems.push({ path: at('startValue'), rule: 'decimal' });
      if (!isDecimal(targetValue) && (!allowMissingValues || targetValue !== null)) problems.push({ path: at('targetValue'), rule: 'decimal' });
      if (isDecimal(startValue) && isDecimal(targetValue)) {
        const start = Number(startValue);
        const target = Number(targetValue);
        if (target === start) problems.push({ path: at('targetValue'), rule: 'target_equals_start' });
        else if ((direction === 'increase') !== (target > start)) problems.push({ path: at('targetValue'), rule: 'target_against_direction' });
      }
    }
    if (direction === 'maintain') {
      bound = input.bound ?? null;
      observationCadence = input.observationCadence ?? null;
      if (bound === null || !(BOUNDS as readonly string[]).includes(bound)) problems.push({ path: at('bound'), rule: 'key_result_bound' });
      if (observationCadence === null || !(OBSERVATION_CADENCES as readonly string[]).includes(observationCadence)) {
        problems.push({ path: at('observationCadence'), rule: 'observation_cadence' });
      }
      if (bound === 'at_least' || bound === 'within') {
        lowerValue = text(input.lowerValue);
        if (!isDecimal(lowerValue) && (!allowMissingValues || lowerValue !== null)) problems.push({ path: at('lowerValue'), rule: 'decimal' });
      }
      if (bound === 'at_most' || bound === 'within') {
        upperValue = text(input.upperValue);
        if (!isDecimal(upperValue) && (!allowMissingValues || upperValue !== null)) problems.push({ path: at('upperValue'), rule: 'decimal' });
      }
      if (bound === 'within' && isDecimal(lowerValue) && isDecimal(upperValue) && Number(lowerValue) > Number(upperValue)) {
        problems.push({ path: at('upperValue'), rule: 'limits_reversed' });
      }
    }
  }
  const currency = input.kind === 'currency' ? text(input.currency)?.toUpperCase() ?? null : null;
  if (input.kind === 'currency' && (currency === null || !CURRENCY.test(currency))) problems.push({ path: at('currency'), rule: 'currency' });
  if (input.kind === 'milestone') {
    const given = input.milestones ?? [];
    if (given.length === 0 || given.length > MILESTONES_MAX) problems.push({ path: at('milestones'), rule: 'milestone_count' });
    const ids = new Set<string>();
    milestones = given.map((item, position) => {
      const id = text(item.id) ?? newId();
      if (ids.has(id)) problems.push({ path: at('milestones', position, 'id'), rule: 'milestone_duplicate' });
      ids.add(id);
      const name = text(item.title);
      if (name === null || name.length > TITLE_MAX) problems.push({ path: at('milestones', position, 'title'), rule: 'milestone_title' });
      const dueOn = text(item.dueOn);
      if (dueOn !== null && !LocalDate.is(dueOn)) problems.push({ path: at('milestones', position, 'dueOn'), rule: 'date' });
      const milestoneWeight = text(item.weight) ?? '1';
      if (!isWeight(milestoneWeight)) problems.push({ path: at('milestones', position, 'weight'), rule: 'weight' });
      return { id, title: name ?? '', dueOn, weight: milestoneWeight };
    });
  }
  return {
    id: text(input.id),
    title: title ?? '',
    kind: input.kind,
    direction,
    unitLabel: input.kind === 'number' ? text(input.unitLabel) : null,
    currency,
    startValue,
    targetValue,
    bound,
    lowerValue,
    upperValue,
    observationCadence,
    milestones,
    weight,
    pace: input.pace ?? true,
    ...(source === 'update' ? {} : { source, indicatorId: input.indicatorId ?? null, bindingMode: input.bindingMode ?? null, sourceGoalId: input.sourceGoalId ?? null }),
  };
}

/**
 * The definition with its defaults, or every problem with the path of the field it is about. The
 * goal's dates default to the cycle's and must fall inside it.
 */
export function checkDefinition(input: DefinitionInput, cycle: { readonly startsOn: LocalDate; readonly endsOn: LocalDate }, newId: () => string, allowMissingValues = false): Checked {
  const problems: DefinitionProblem[] = [];
  const title = text(input.title);
  if (title === null || title.length > TITLE_MAX) problems.push({ path: ['title'], rule: 'goal_title' });
  const description = text(input.description);
  if (description !== null && description.length > DESCRIPTION_MAX) problems.push({ path: ['description'], rule: 'goal_description' });
  const ambition = input.ambition ?? 'committed';
  if (!(AMBITIONS as readonly string[]).includes(ambition)) problems.push({ path: ['ambition'], rule: 'ambition' });
  const startsOn = input.startsOn ?? cycle.startsOn;
  const dueOn = input.dueOn ?? cycle.endsOn;
  if (LocalDate.isAfter(startsOn, dueOn)) problems.push({ path: ['dueOn'], rule: 'goal_due_before_start' });
  else if (LocalDate.isBefore(startsOn, cycle.startsOn) || LocalDate.isAfter(dueOn, cycle.endsOn)) problems.push({ path: ['startsOn'], rule: 'goal_outside_cycle' });
  const weight = text(input.weight);
  if (weight !== null && !isWeight(weight)) problems.push({ path: ['weight'], rule: 'weight' });
  const given = input.keyResults ?? [];
  if (given.length > KEY_RESULTS_MAX) problems.push({ path: ['keyResults'], rule: 'key_result_count' });
  const keyResults = given.map((line, index) => checkLine(line, index, newId, problems, allowMissingValues));
  const ids = keyResults.flatMap(line => (line.id ? [line.id] : []));
  if (new Set(ids).size !== ids.length) problems.push({ path: ['keyResults'], rule: 'key_result_duplicate' });
  if (problems.length > 0) return { definition: null, problems };
  return { definition: { title: title!, description, ambition, startsOn, dueOn, weight, keyResults }, problems: [] };
}
