/**
 * What the results screens show of a Release: rows of cells with their Themes and eNPS, labels, the
 * comparison with the previous Round and the difference from the total. Values are the Release's,
 * formatted, never recomputed from anything the Release did not publish. Internal to the `results`
 * group.
 *
 * A metric in a cell is one of: a value (with its delta and its difference from the total, each
 * where both sides are shown with 10 or more answers); the three bands only (eNPS under 10 answers);
 * hidden, read "—, fewer than {minimum} answers" for a hidden and an empty cell alike; or not asked.
 */
import { and, eq } from 'drizzle-orm';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { DEFAULT_DETAIL_MINIMUM, type PublishedCount, type ReleasedCell, type Share, TOTAL_VIEW } from '../../../kernel/questionnaire';
import { listEstablishments, listLegalEntities } from '../../../kernel/structure';
import { unitTree } from '../../org';
import { type LocalizedText, climateToday } from '../surveys/kinds';
import { bankByKey } from '../surveys/bank';
import { type SurveyElement, itemIdOf } from '../surveys/domain/content';
import { climateSurveyRevision } from '../surveys/schema';
import type { RoundRow } from '../rounds/rounds';
import { type CellFigures, type Delta, type ThemeItems, enpsDelta, themeDelta } from './domain/compare';
import type { Lens } from './lens';
import { ENPS_ITEM, REPORTING_GROUP, type ReportingGroupRow, type RoundRelease, UNIT_TOP, figuresOf, isTotal } from './release';
import type { DropSignalRow } from './signals';

/** How one dimension of a cell reads: a name the structure gives, or a code the client translates. */
export interface GroupLabel {
  readonly dimension: string;
  /** The group value (an id or a code); `null` for "unknown". */
  readonly value: string | null;
  /** The unit, Legal Entity or Establishment's name; for a residual or "(direct)" group, its `unit_top` unit's. */
  readonly name: string | null;
  /** `unit`, `entity`: a name; `residual`: "Other teams in {name}"; `direct`: "{name} (direct)"; `code`: a translated value. */
  readonly kind: 'unit' | 'entity' | 'residual' | 'direct' | 'code';
}

export type MetricView
  = | {
    readonly state: 'value';
    readonly value: number;
    /** Against the previous released Round of the Series. */
    readonly delta: Delta | null;
    /** The cell's value minus the total's, where the viewer may read the total. */
    readonly vsTotal: number | null;
  }
  | { readonly state: 'bands'; readonly bands: readonly Share[] }
  | { readonly state: 'hidden'; readonly minimum: number }
  | { readonly state: 'not_asked' };

export type Comparison = 'compared' | 'no_comparison' | 'structure_changed' | 'no_previous';

export interface ResultRowView {
  readonly key: string;
  readonly view: string;
  /** 0 the total, 1 a cell of one dimension (or a `unit_top` unit), 2 a Reporting Group under its unit. */
  readonly depth: 0 | 1 | 2;
  readonly labels: readonly GroupLabel[];
  readonly state: 'shown' | 'hidden';
  readonly minimum: number;
  /** As the Release publishes it: exact, or a range; `null` where hidden. */
  readonly answered: PublishedCount | null;
  readonly themes: Readonly<Record<string, MetricView>>;
  readonly enps: MetricView;
  readonly comparison: Comparison;
}

export interface ThemeRef {
  readonly code: string;
  /** A Theme of the Organization's own; `null` for a shipped Theme, named by the client. */
  readonly name: LocalizedText | null;
}

export interface DropSignalView {
  readonly id: Id;
  readonly view: string;
  readonly cellKey: string;
  readonly labels: readonly GroupLabel[];
  /** `enps`, or a Theme's code. */
  readonly metric: string;
  readonly previous: number;
  readonly current: number;
}

/** Names of the structure the labels use, read once per screen. */
export interface Names {
  readonly units: ReadonlyMap<string, string>;
  readonly entities: ReadonlyMap<string, string>;
  readonly establishments: ReadonlyMap<string, string>;
}

/** The structure's names today; a unit the structure does not know (a test's fake unit) has none. */
export async function namesOf(ctx: OperationContext): Promise<Names> {
  const units = new Map<string, string>();
  try {
    for (const unit of (await unitTree(ctx, { on: climateToday(ctx) })).units) units.set(unit.id, unit.name);
  }
  catch {
    // No unit tree to read: the labels carry ids only.
  }
  const entities = new Map((await listLegalEntities(ctx, { includeInactive: true })).map(entity => [entity.id as string, entity.tradeName ?? entity.legalName]));
  const establishments = new Map((await listEstablishments(ctx, { includeInactive: true })).map(item => [item.id as string, `${item.legalEntityName} · ${item.registrationFormatted}`]));
  return { units, entities, establishments };
}

/** The labels of a cell's group, in the order of its dimensions. */
export function labelsOf(group: Readonly<Record<string, string | null>>, groups: ReadonlyMap<Id, ReportingGroupRow>, names: Names): GroupLabel[] {
  return Object.keys(group).sort((a, b) => (a === UNIT_TOP ? -1 : b === UNIT_TOP ? 1 : a.localeCompare(b))).map((dimension): GroupLabel => {
    const value = group[dimension] ?? null;
    if (value === null) return { dimension, value, name: null, kind: 'code' };
    if (dimension === UNIT_TOP) return { dimension, value, name: names.units.get(value) ?? null, kind: 'unit' };
    if (dimension === REPORTING_GROUP) {
      const row = groups.get(value as Id);
      if (!row) return { dimension, value, name: null, kind: 'unit' };
      const [only] = row.members;
      if (row.residual) return { dimension, value, name: names.units.get(row.unitTopId) ?? null, kind: 'residual' };
      if (only === 'direct') return { dimension, value, name: names.units.get(row.unitTopId) ?? null, kind: 'direct' };
      return { dimension, value, name: only ? names.units.get(only) ?? null : null, kind: 'unit' };
    }
    if (dimension === 'legal_entity') return { dimension, value, name: names.entities.get(value) ?? null, kind: 'entity' };
    if (dimension === 'establishment') return { dimension, value, name: names.establishments.get(value) ?? null, kind: 'entity' };
    return { dimension, value, name: null, kind: 'code' };
  });
}

/** The Themes of a Release, with the names of the Organization's own. */
export async function themeRefs(ctx: OperationContext, themes: readonly ThemeItems[]): Promise<ThemeRef[]> {
  const bank = await bankByKey(ctx);
  const named = new Map<string, LocalizedText>();
  for (const item of bank.values()) if (item.themeName) named.set(item.theme, item.themeName);
  return themes.map(theme => ({ code: theme.theme, name: named.get(theme.theme) ?? null }));
}

/** The comparison the screens draw a cell against: the previous Round's Release and its cells by comparison key. */
export interface Baseline {
  readonly release: RoundRelease;
  readonly cells: ReadonlyMap<string, CellFigures>;
  /** `unit_top` units the previous Round broke down into Reporting Groups. */
  readonly brokenDown: ReadonlySet<string>;
}

export function baselineOf(previous: RoundRelease | null): Baseline | null {
  if (!previous || previous.outcome !== 'released') return null;
  const cells = new Map<string, CellFigures>();
  const brokenDown = new Set<string>();
  for (const cell of previous.cells) {
    const top = cell.group[UNIT_TOP];
    if (cell.group[REPORTING_GROUP] !== undefined && top) brokenDown.add(top);
    if (cell.decision === 'shown') {
      const figures = figuresOf(cell, previous.groups);
      cells.set(figures.match, figures);
    }
  }
  return { release: previous, cells, brokenDown };
}

/** A cell's eNPS figure, where the Release shows it. */
export function enpsOf(cell: ReleasedCell): number | null {
  const item = cell.items[ENPS_ITEM];
  return item?.decision === 'shown' ? item.enps : null;
}

function metricOf(input: {
  readonly cell: ReleasedCell;
  readonly value: number | null;
  readonly delta: Delta | null;
  readonly total: number | null;
  readonly bands?: readonly Share[] | null;
}): MetricView {
  if (input.cell.decision !== 'shown') return { state: 'hidden', minimum: input.cell.minimum };
  if (input.value !== null) {
    const vsTotal = input.total !== null && !isTotal(input.cell) ? input.value - input.total : null;
    return { state: 'value', value: input.value, delta: input.delta, vsTotal };
  }
  if (input.bands) return { state: 'bands', bands: input.bands };
  return { state: 'hidden', minimum: DEFAULT_DETAIL_MINIMUM };
}

/** The rows of cells, as a screen shows them. `total` is the Release's total when the viewer may read it. */
export function rowsOf(input: {
  readonly release: RoundRelease;
  readonly cells: readonly ReleasedCell[];
  readonly total: ReleasedCell | null;
  readonly baseline: Baseline | null;
  readonly names: Names;
  readonly view: string;
}): ResultRowView[] {
  const { release, baseline } = input;
  const totalFigures = input.total?.decision === 'shown' ? input.total : null;
  return input.cells.map((cell): ResultRowView => {
    const figures = figuresOf(cell, release.groups);
    const old = baseline?.cells.get(figures.match) ?? null;
    const themes: Record<string, MetricView> = {};
    for (const theme of release.themes) {
      const earlier = baseline?.release.themes.find(entry => entry.theme === theme.theme);
      const delta = old && earlier && cell.decision === 'shown' ? themeDelta(figures, old, theme.items, earlier.items) : null;
      themes[theme.theme] = metricOf({ cell, value: cell.composites[theme.theme] ?? null, delta, total: totalFigures?.composites[theme.theme] ?? null });
    }
    const item = cell.items[ENPS_ITEM];
    const enps: MetricView = !release.enpsAsked
      ? { state: 'not_asked' }
      : metricOf({
          cell,
          value: enpsOf(cell),
          delta: old && cell.decision === 'shown' ? enpsDelta(figures, old) : null,
          total: totalFigures ? enpsOf(totalFigures) : null,
          bands: item?.decision === 'band_only' ? item.bands : null,
        });
    const top = cell.group[UNIT_TOP];
    const compared = (enps.state === 'value' && enps.delta !== null) || Object.values(themes).some(metric => metric.state === 'value' && metric.delta !== null);
    const comparison: Comparison = baseline === null
      ? 'no_previous'
      : old !== null
        ? compared ? 'compared' : 'no_comparison'
        : cell.group[REPORTING_GROUP] !== undefined && top && baseline.brokenDown.has(top) ? 'structure_changed' : 'no_comparison';
    const depth = isTotal(cell) ? 0 : cell.group[REPORTING_GROUP] !== undefined ? 2 : 1;
    return {
      key: cell.key,
      view: input.view,
      depth,
      labels: labelsOf(cell.group, release.groups, input.names),
      state: cell.decision,
      minimum: cell.minimum,
      answered: cell.decision === 'shown' ? cell.answered : null,
      themes,
      enps,
      comparison,
    };
  });
}

const labelText = (labels: readonly GroupLabel[]) => labels.map(label => label.name ?? label.value ?? '').join(' / ');

/**
 * The cells of one view the lens lets the viewer read, in screen order. The hierarchy puts each
 * `unit_top` unit above its Reporting Groups, a residual last; other views order by label.
 */
export function cellsOfView(release: RoundRelease, lens: Lens, view: string, names: Names): ReleasedCell[] {
  const readable = release.cells.filter(cell => lens.cells.has(cell.key));
  if (view === TOTAL_VIEW) return readable.filter(isTotal);
  const entry = release.views.find(item => item.key === view);
  if (!entry) return [];
  const inView = readable.filter(cell => cell.views.includes(view));
  const sortKey = (cell: ReleasedCell) => {
    const group = cell.group[REPORTING_GROUP];
    const row = group ? release.groups.get(group as Id) : undefined;
    return `${row?.residual ? '1' : '0'}${labelText(labelsOf(cell.group, release.groups, names))}`;
  };
  if (entry.groupBy.includes(REPORTING_GROUP)) {
    const tops = readable.filter(cell => Object.keys(cell.group).length === 1 && cell.group[UNIT_TOP] !== undefined);
    const topIds = [...new Set(inView.map(cell => cell.group[UNIT_TOP] ?? null))];
    const ordered: ReleasedCell[] = [];
    const byName = (id: string | null) => (id === null ? '\uffff' : names.units.get(id) ?? id);
    for (const top of topIds.sort((a, b) => byName(a).localeCompare(byName(b)))) {
      const head = tops.find(cell => cell.group[UNIT_TOP] === top);
      if (head) ordered.push(head);
      ordered.push(...inView.filter(cell => (cell.group[UNIT_TOP] ?? null) === top).sort((a, b) => sortKey(a).localeCompare(sortKey(b))));
    }
    return ordered;
  }
  return inView.sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
}

/** The signals whose cell the viewer may read, labelled. */
export function signalViews(signals: readonly DropSignalRow[], lens: Lens, release: RoundRelease, names: Names): DropSignalView[] {
  return signals.filter(signal => lens.cells.has(signal.cellKey)).map(signal => ({
    id: signal.id,
    view: signal.view,
    cellKey: signal.cellKey,
    labels: labelsOf(signal.group, release.groups, names),
    metric: signal.metric,
    previous: signal.previousValue,
    current: signal.currentValue,
  }));
}

/** An item of the Round as the overview lists it: its text and what the total shows of it. */
export interface ItemResultView {
  readonly id: string;
  readonly theme: string | null;
  readonly text: LocalizedText;
  readonly type: string;
  readonly decision: 'shown' | 'band_only' | 'hidden';
  /** Share of each band (favourable, neutral, unfavourable; promoter, passive, detractor). */
  readonly bands: readonly Share[];
}

/** The total's items with their texts, in the order the Round asked them. */
export async function itemsOf(ctx: OperationContext, round: RoundRow, total: ReleasedCell | null): Promise<ItemResultView[]> {
  if (!total || total.decision !== 'shown') return [];
  const [revision] = await ctx.tx.select({ content: climateSurveyRevision.content }).from(climateSurveyRevision).where(and(
    eq(climateSurveyRevision.organizationId, ctx.organization.id),
    eq(climateSurveyRevision.surveyId, round.surveyId),
    eq(climateSurveyRevision.number, round.surveyRevision),
  ));
  if (!revision) return [];
  const bank = await bankByKey(ctx);
  const elements: readonly SurveyElement[] = revision.content.elements;
  return elements.flatMap((element): ItemResultView[] => {
    if (element.kind === 'heading' || element.kind === 'open') return [];
    const id = itemIdOf(element);
    const result = total.items[id];
    if (!result) return [];
    const bankItem = element.kind === 'bank' ? bank.get(element.key) : undefined;
    const text = element.kind === 'bank' ? bankItem?.text ?? {} : element.text;
    return [{
      id,
      theme: bankItem?.theme ?? null,
      text,
      type: element.kind === 'bank' ? bankItem?.type ?? 'scale' : element.type,
      decision: result.decision,
      bands: result.decision === 'hidden' ? [] : result.bands,
    }];
  });
}
