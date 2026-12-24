/**
 * The Release Plan of a `survey` Collection (ADR 0130): what its one Release will ever show, frozen
 * when the Collection opens. The engine refuses a shape it cannot protect; there is no free
 * cross-tabulation.
 *
 * - **Dimensions** (at most four): a code, its own minimum (it can only raise the Collection's)
 *   and, for the hierarchy, the dimension it is nested in (`reporting_group` in `unit_top`).
 * - **Views** (at most eight): the total is implicit (`total`); a view breaks results down by one
 *   dimension, or by two when one is nested in the other. Nothing else.
 * - **Bands**: per item, the band of each substantive answer (`favourable`, `neutral`,
 *   `unfavourable` on a 1–5 scale), at most three bands. An item without a band map is checked
 *   by its answers themselves.
 * - **Composites**: a Theme, the mean share of one band over its items, shown in a cell only
 *   where every one of its items is shown.
 * - **Detail and comments**: below `detailMinimum` answers (default 10) an item in a cell shows
 *   only its bands; a text item's comments are kept only when it received `commentMinimum`
 *   (default 10) non-empty ones.
 * - **Expected groups**: the admitted cohort of each combination of group values, known before
 *   anyone answers; the Release lists their empty cells and counts admitted people from them.
 *
 * A survey asks only what a Release can carry: scales, eNPS, single and multiple choices, yes/no,
 * text and headings, and no Item Condition (`showIf`).
 */
import { HuvelaError } from '../../errors';
import { MINIMUM_FLOOR } from '../../disclosure';
import { type ItemType, type QuestionnaireDefinition, type QuestionnaireItem, YES_NO } from './definition';

/** At most four dimensions (as every Collection) and eight views. */
export const MAX_RELEASE_VIEWS = 8;
const MAX_BANDS = 3;
const MAX_EXPECTED_GROUPS = 2000;
const MAX_ADMITTED = 1_000_000;
/** The detail and comment minimums when the plan names none. */
export const DEFAULT_DETAIL_MINIMUM = 10;
export const DEFAULT_COMMENT_MINIMUM = 10;
/** The key of the implicit view of the whole Collection. */
export const TOTAL_VIEW = 'total';

const CODE = /^[a-z][a-z0-9_]*$/;

/** The item types a survey may ask: what a Release carries, plus text and headings. */
export const SURVEY_ITEM_TYPES = ['scale', 'nps', 'single_choice', 'multi_choice', 'yes_no', 'text', 'heading'] as const satisfies readonly ItemType[];
/** The item types a Release reports on, cell by cell. */
export const RELEASED_ITEM_TYPES = ['scale', 'nps', 'single_choice', 'multi_choice', 'yes_no'] as const satisfies readonly ItemType[];

export interface PlannedDimension {
  readonly code: string;
  /** Raises the minimum of every cell that fixes this dimension. */
  readonly minimum?: number;
  /** The dimension this one is nested in: each of its values lies in one value of that one. */
  readonly nestedIn?: string;
}

export interface PlannedView {
  readonly key: string;
  readonly groupBy: readonly string[];
}

export interface PlannedComposite {
  readonly key: string;
  readonly items: readonly string[];
  /** The band whose share is averaged over the items (`favourable`). */
  readonly band: string;
}

export interface PlannedGroup {
  readonly group: Readonly<Record<string, string | null>>;
  readonly admitted: number;
}

/** What an area passes as `release` when it opens a `survey` Collection. */
export interface ReleasePlanInput {
  readonly views?: readonly PlannedView[];
  readonly bands?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  readonly composites?: readonly PlannedComposite[];
  readonly detailMinimum?: number;
  readonly commentMinimum?: number;
  readonly expectedGroups?: readonly PlannedGroup[];
}

/** The frozen plan, as stored with the Collection. */
export interface ReleasePlan {
  readonly dimensions: readonly PlannedDimension[];
  readonly views: readonly PlannedView[];
  readonly bands: Readonly<Record<string, Readonly<Record<string, string>>>>;
  readonly composites: readonly PlannedComposite[];
  readonly detailMinimum: number;
  readonly commentMinimum: number;
  readonly expectedGroups: readonly PlannedGroup[];
}

/** A dimension as `openCollection` takes it: a code, or a code with its minimum and nesting (surveys). */
export type DimensionInput = string | PlannedDimension;

type Path = readonly (string | number)[];

class Issues {
  readonly list: { path: Path; message: string }[] = [];
  add(path: Path, message: string): void {
    this.list.push({ path, message });
  }

  throwIfAny(): void {
    if (this.list.length === 0) return;
    throw new HuvelaError('invalid_input', {
      i18nKey: 'huvela.questionnaire.errors.release_plan_invalid',
      message: 'The Release Plan is not one the engine can protect',
      details: { issues: this.list },
    });
  }
}

const isWhole = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value);

/** The substantive answers of a released item: its points, or its visible options. */
export function valuesOf(item: QuestionnaireItem): string[] {
  if (item.type === 'scale') return Array.from({ length: item.scale.max - item.scale.min + 1 }, (_, i) => String(item.scale.min + i));
  if (item.type === 'nps') return Array.from({ length: 11 }, (_, i) => String(i));
  if (item.type === 'yes_no') return [...YES_NO];
  if (item.type === 'single_choice' || item.type === 'multi_choice') return item.options.filter(option => !option.hidden).map(option => option.id);
  return [];
}

/** The visible items a Release reports on. */
export function releasedItems(definition: QuestionnaireDefinition): QuestionnaireItem[] {
  return definition.items.filter(item => !item.hidden && (RELEASED_ITEM_TYPES as readonly string[]).includes(item.type));
}

/**
 * Refuses a version a survey cannot ask: an Item Condition, or an item type a Release
 * cannot carry (a date, a number, an attachment, a Person).
 */
export function refuseSurveyItems(definition: QuestionnaireDefinition): void {
  const visible = definition.items.filter(item => !item.hidden);
  const conditioned = visible.filter(item => item.showIf !== undefined);
  if (conditioned.length > 0) {
    throw new HuvelaError('domain_rule_violated', {
      i18nKey: 'huvela.questionnaire.errors.survey_conditions',
      params: { items: conditioned.map(item => item.id).join(', ') },
      message: 'A survey asks every question of everyone: no Item Condition',
    });
  }
  const other = visible.filter(item => !(SURVEY_ITEM_TYPES as readonly string[]).includes(item.type));
  if (other.length > 0) {
    throw new HuvelaError('domain_rule_violated', {
      i18nKey: 'huvela.questionnaire.errors.survey_item_types',
      params: { items: other.map(item => item.id).join(', ') },
      message: 'A survey asks only scales, eNPS, choices, yes/no and text',
    });
  }
}

function dimensionsOf(input: readonly DimensionInput[], issues: Issues): PlannedDimension[] {
  const dimensions = input.map((entry): PlannedDimension => (typeof entry === 'string' ? { code: entry } : entry));
  const codes = dimensions.map(dimension => dimension.code);
  dimensions.forEach((dimension, index) => {
    const path = ['dimensions', index];
    if (dimension.minimum !== undefined && (!isWhole(dimension.minimum) || dimension.minimum < MINIMUM_FLOOR)) {
      issues.add([...path, 'minimum'], `A whole number of at least ${MINIMUM_FLOOR}`);
    }
    if (dimension.nestedIn === undefined) return;
    const parent = dimensions.find(other => other.code === dimension.nestedIn);
    if (!parent || parent.code === dimension.code) issues.add([...path, 'nestedIn'], 'Another dimension of the Collection');
    else if (parent.nestedIn !== undefined) issues.add([...path, 'nestedIn'], 'A dimension that is not nested itself');
  });
  return dimensions.map(({ code, minimum, nestedIn }) => ({
    code,
    ...(minimum !== undefined ? { minimum } : {}),
    ...(nestedIn !== undefined && codes.includes(nestedIn) ? { nestedIn } : {}),
  }));
}

function viewsOf(input: readonly PlannedView[], dimensions: readonly PlannedDimension[], issues: Issues): PlannedView[] {
  if (input.length > MAX_RELEASE_VIEWS) issues.add(['release', 'views'], `At most ${MAX_RELEASE_VIEWS} views`);
  const keys = new Set<string>();
  const shapes = new Set<string>();
  const nested = (child: string, parent: string) => dimensions.some(dimension => dimension.code === child && dimension.nestedIn === parent);
  input.forEach((view, index) => {
    const path = ['release', 'views', index];
    if (typeof view.key !== 'string' || !CODE.test(view.key) || view.key === TOTAL_VIEW || keys.has(view.key)) {
      issues.add([...path, 'key'], `A distinct snake_case key other than ${TOTAL_VIEW}`);
    }
    keys.add(view.key);
    const groupBy: readonly string[] = Array.isArray(view.groupBy) ? view.groupBy : [];
    if (!groupBy.every(code => dimensions.some(dimension => dimension.code === code))) {
      issues.add([...path, 'groupBy'], 'Dimensions of the Collection');
      return;
    }
    const [first, second] = groupBy;
    const single = groupBy.length === 1;
    const pair = groupBy.length === 2 && first !== undefined && second !== undefined && (nested(first, second) || nested(second, first));
    if (!single && !pair) issues.add([...path, 'groupBy'], 'One dimension, or two when one is nested in the other');
    const shape = [...groupBy].sort().join('|');
    if (shapes.has(shape)) issues.add([...path, 'groupBy'], 'Each view breaks down by different dimensions');
    shapes.add(shape);
  });
  return input.map(view => ({ key: view.key, groupBy: Array.isArray(view.groupBy) ? [...view.groupBy] : [] }));
}

function bandsOf(definition: QuestionnaireDefinition, input: Readonly<Record<string, Readonly<Record<string, string>>>>, issues: Issues) {
  const items = new Map(releasedItems(definition).map(item => [item.id, item]));
  const bands: Record<string, Record<string, string>> = {};
  for (const [itemId, map] of Object.entries(input)) {
    const path = ['release', 'bands', itemId];
    const item = items.get(itemId);
    if (!item || item.type === 'multi_choice') {
      issues.add(path, 'A scale, eNPS, single choice or yes/no item of the version');
      continue;
    }
    const values = valuesOf(item);
    const entries = Object.entries(map ?? {});
    for (const [value, band] of entries) {
      if (!values.includes(value)) issues.add([...path, value], `Not an answer of ${itemId}`);
      if (typeof band !== 'string' || !CODE.test(band)) issues.add([...path, value], 'A snake_case band code');
    }
    for (const value of values) if (!entries.some(([given]) => given === value)) issues.add([...path, value], 'Every answer has a band');
    if (new Set(entries.map(([, band]) => band)).size > MAX_BANDS) issues.add(path, `At most ${MAX_BANDS} bands`);
    bands[itemId] = Object.fromEntries(entries);
  }
  return bands;
}

function compositesOf(input: readonly PlannedComposite[], bands: Readonly<Record<string, Readonly<Record<string, string>>>>, issues: Issues) {
  const keys = new Set<string>();
  input.forEach((composite, index) => {
    const path = ['release', 'composites', index];
    if (typeof composite.key !== 'string' || !CODE.test(composite.key) || keys.has(composite.key)) issues.add([...path, 'key'], 'A distinct snake_case key');
    keys.add(composite.key);
    const items = Array.isArray(composite.items) ? composite.items : [];
    if (items.length === 0 || new Set(items).size !== items.length) issues.add([...path, 'items'], 'Distinct items, at least one');
    items.forEach((itemId, position) => {
      if (!Object.values(bands[itemId] ?? {}).includes(composite.band)) issues.add([...path, 'items', position], `An item with the band ${composite.band}`);
    });
  });
  return input.map(composite => ({ key: composite.key, items: [...composite.items], band: composite.band }));
}

function expectedOf(input: readonly PlannedGroup[], dimensions: readonly PlannedDimension[], issues: Issues): PlannedGroup[] {
  if (input.length > MAX_EXPECTED_GROUPS) issues.add(['release', 'expectedGroups'], `At most ${MAX_EXPECTED_GROUPS} groups`);
  const seen = new Set<string>();
  return input.map((expected, index) => {
    const path = ['release', 'expectedGroups', index];
    const group: Record<string, string | null> = {};
    for (const dimension of dimensions) {
      const value = expected.group?.[dimension.code] ?? null;
      if (value !== null && (typeof value !== 'string' || value.length === 0)) issues.add([...path, 'group', dimension.code], 'A code or id, or null');
      group[dimension.code] = value;
    }
    for (const code of Object.keys(expected.group ?? {})) {
      if (!dimensions.some(dimension => dimension.code === code)) issues.add([...path, 'group', code], 'A dimension of the Collection');
    }
    const signature = JSON.stringify(dimensions.map(dimension => group[dimension.code]));
    if (seen.has(signature)) issues.add([...path, 'group'], 'Each expected group is listed once');
    seen.add(signature);
    if (!isWhole(expected.admitted) || expected.admitted < 0 || expected.admitted > MAX_ADMITTED) issues.add([...path, 'admitted'], 'A whole number of people');
    return { group, admitted: expected.admitted };
  });
}

function minimumOfPlan(value: number | undefined, fallback: number, path: Path, issues: Issues): number {
  if (value === undefined) return fallback;
  if (!isWhole(value) || value < MINIMUM_FLOOR) issues.add(path, `A whole number of at least ${MINIMUM_FLOOR}`);
  return value;
}

/**
 * The frozen Release Plan of a survey of `definition` over `dimensions`, or `invalid_input`
 * naming every refused path.
 */
export function parseReleasePlan(definition: QuestionnaireDefinition, dimensions: readonly DimensionInput[], input: ReleasePlanInput | undefined): ReleasePlan {
  const issues = new Issues();
  const planned = dimensionsOf(dimensions, issues);
  const release = input ?? {};
  const views = viewsOf(release.views ?? [], planned, issues);
  const bands = bandsOf(definition, release.bands ?? {}, issues);
  const composites = compositesOf(release.composites ?? [], bands, issues);
  const detailMinimum = minimumOfPlan(release.detailMinimum, DEFAULT_DETAIL_MINIMUM, ['release', 'detailMinimum'], issues);
  const commentMinimum = minimumOfPlan(release.commentMinimum, DEFAULT_COMMENT_MINIMUM, ['release', 'commentMinimum'], issues);
  const expectedGroups = expectedOf(release.expectedGroups ?? [], planned, issues);
  issues.throwIfAny();
  return { dimensions: planned, views, bands, composites, detailMinimum, commentMinimum, expectedGroups };
}

/**
 * Whether a Respondent's group values fit the plan's frozen vocabulary: when the plan lists
 * expected groups, each value is one an expected group has for that dimension.
 */
export function fitsVocabulary(plan: ReleasePlan, group: Readonly<Record<string, string | null>>): boolean {
  if (plan.expectedGroups.length === 0) return true;
  return plan.dimensions.every(({ code }) => {
    const value = group[code] ?? null;
    return value === null || plan.expectedGroups.some(expected => expected.group[code] === value);
  });
}
