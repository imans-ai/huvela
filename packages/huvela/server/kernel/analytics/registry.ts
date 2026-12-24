/**
 * The registries of the `analytics` kernel module (ADR 0160), filled from the owning modules'
 * composition files at boot:
 *
 * - `registerSpine(spine)`: once, by `people`: the Population Spine every Fact Source is joined to,
 *   read through the access module so that only the viewer's population comes back.
 * - `registerFactSource(source)`: a versioned, row-level source of coded facts with typed columns,
 *   their roles and Data Classes, `closedThrough`, `supportsAsKnownAt`, `coverage`, `excludesKey`
 *   and how a retained-restricted record's rows count.
 * - `registerDimension(dimension)`: dated values of a relationship (a job level, a shift).
 * - `registerMetric(metric)` with its first Metric Definition, and `publishMetricVersion(code,
 *   definition)` for each later one: versions are immutable and numbered 1, 2, 3.
 * - `registerReleasedCells(cells)`: aggregates an owner releases under its own rule, shown beside
 *   Metrics and never re-sliced.
 * - `registerBoard(board)`: a code-defined set of tiles for one audience.
 *
 * Codes are `<module folder>.<snake_case>`. A column of class `protected`, `health_clinical`,
 * `whistleblowing_identity`, `disciplinary` or `talent`, and a dependant as a subject, are refused
 * at registration; so is a Definition whose aggregation, window and additivity disagree. A code
 * registered twice throws at boot. Each call returns its unregistration, for tests.
 */
import type { PermissionCode } from '@imans/app-kit';
import type { SQL } from 'drizzle-orm';
import { type DataClass, isDataClass } from '../../db/schema/columns';
import type { SubjectColumns } from '../access';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import type { Instant, LocalDate } from '../time';
import {
  COLUMN_ROLES, COLUMN_TYPES, GRAINS, type Grain, type MetricDefinition, REFUSED_CLASSES, RESTRICTED_BEHAVIOURS, type RestrictedBehaviour, SOURCE_SUBJECTS, type SourceColumn, type SourceSubject,
  TIERS, type Tier, checkColumns, checkDefinition,
} from './domain/definition';
import type { CellState, StandardScope } from './domain/explanation';
import type { DimensionInterval, SpineInterval } from './domain/join';
import { type Granularity, GRANULARITIES, type Period } from './domain/periods';
import type { FactRow } from './domain/pipeline';

const CODE = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/;
const SPINE_VALUE = /^[a-z][a-z0-9_]*$/;
const PERMISSION = /^huvela\.[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/;

/** What a source says about how complete its data is for a scope and period. */
export interface SourceCoverage {
  /** History is complete from this day (the Import Run's `history_complete_since`); before it, `unavailable`. */
  readonly completeSince: LocalDate | null;
  /** Copy keys of what else the reader should know ("relationships without a work pattern are left out"). */
  readonly notes?: readonly string[];
}

/** One row of the Population Spine (the domain's interval, with the kernel's ids). */
export interface SpineRow extends SpineInterval {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  /** Recorded relationship bounds for the stock projection; not interval/assignment bounds. */
  readonly relationshipStart?: LocalDate;
  readonly ending?: { readonly lastDay: LocalDate } | null;
  readonly fullTimeEquivalent?: string | null;
}

export interface SpineRegistration {
  /** `people.spine`. */
  readonly code: string;
  readonly version: number;
  /** The columns of the spine's table the viewer's population is written over. */
  readonly subject: SubjectColumns;
  /** The kind of the spine's subjects, for the access log. */
  readonly subjectKind: string;
  /** The class of the spine's coordinates (Legal Entity, Establishment, units, dates). */
  readonly dataClass: DataClass;
  /** Its other coded values (`kind`, `worker_category`, `counts_as_headcount`), with their class and name. */
  readonly dimensions: Readonly<Record<string, { readonly dataClass: DataClass; readonly labelKey: string }>>;
  readonly supportsAsKnownAt: boolean;
  /** The spine is final up to this day for the scope (people: the previous month end plus a grace period). */
  closedThrough(ctx: OperationContext, scope: StandardScope): Promise<LocalDate | null>;
  coverage(ctx: OperationContext, scope: StandardScope, period: Period): Promise<SourceCoverage>;
  /** The rows meeting the period whose subject satisfies `where` (the viewer's population). */
  rows(ctx: OperationContext, input: { readonly where: SQL; readonly period: Period; readonly asKnownAt: Instant | null }): Promise<readonly SpineRow[]>;
}

export interface FactSourceRegistration {
  readonly kind?: 'fact';
  /** `<module folder>.<snake_case>`: `people.exits`. */
  readonly code: string;
  readonly version: number;
  readonly grain: Grain;
  readonly subject: SourceSubject;
  /**
   * The columns, by the name the rows use: the subject's key (`relationship` or `person`), the date
   * of an event or the `from` and `to` of an interval or period, coded dimensions and quantities.
   */
  readonly columns: Readonly<Record<string, SourceColumn>>;
  closedThrough(ctx: OperationContext, scope: StandardScope): Promise<LocalDate | null>;
  readonly supportsAsKnownAt: boolean;
  coverage(ctx: OperationContext, scope: StandardScope, period: Period): Promise<SourceCoverage>;
  /** A clock-dependent source may pin its observation boundary in the evaluation cache key. */
  cachePin?(ctx: OperationContext, scope: StandardScope): Promise<LocalDate | null>;
  /** False for a derived source that cannot yet pin all its mutable inputs. */
  readonly cacheable?: boolean;
  /** Counts distinct relationships in these coverage states after access, date, scope and filters. */
  readonly coverageColumn?: {
    readonly column: string;
    readonly states: Readonly<Record<string, { readonly labelKey: string; readonly exclude?: true }>>;
  };
  /** What the source leaves out, in words; none when it leaves out nothing. */
  readonly excludesKey: string | null;
  /** How a retained-restricted record's rows count (ADR 0162). */
  readonly restricted: RestrictedBehaviour;
  /**
   * The rows meeting the period about the given relationships or Persons (the viewer's
   * population on the spine): codes, dates and quantities only, never names or free text.
   */
  rows(ctx: OperationContext, input: {
    readonly period: Period;
    readonly relationshipIds: readonly Id[];
    readonly personIds: readonly Id[];
    readonly asKnownAt: Instant | null;
    readonly scope: StandardScope;
    readonly dimensions: readonly string[];
    readonly filters: Readonly<Record<string, readonly string[]>>;
    /** The trusted month-close worker has Organization-wide access to open workforce facts. */
    readonly workforceBaseline?: true;
  }): Promise<readonly FactRow[]>;
}

export interface DimensionRegistration {
  /** `<module folder>.<snake_case>`: `org.job_level`. */
  readonly code: string;
  readonly version: number;
  readonly subject: 'relationship';
  readonly dataClass: DataClass;
  readonly tier: Tier;
  readonly labelKey: string;
  readonly supportsAsKnownAt: boolean;
  rows(ctx: OperationContext, input: { readonly period: Period; readonly relationshipIds: readonly Id[]; readonly asKnownAt: Instant | null }): Promise<readonly DimensionInterval[]>;
}

export interface MetricRegistration {
  /** `<module folder>.<snake_case>`: `people.headcount`. The owner is the module. */
  readonly code: string;
  readonly labelKey: string;
  /** Its first Metric Definition, version 1. */
  readonly definition: MetricDefinition;
}

/** One aggregate an owner released under its own rule. */
export interface ReleasedCell {
  readonly key: string;
  readonly coordinates: Readonly<Record<string, string | null>>;
  readonly state: CellState;
  readonly value: number | null;
  /** The owner's reason for a cell without a value. */
  readonly reason: string | null;
}

export interface ReleasedCellsView {
  /** The copy key of the rule the owner released them under. */
  readonly ruleKey: string;
  readonly releasedAt: Instant | null;
  readonly cells: readonly ReleasedCell[];
}

export interface ReleasedCellsRegistration {
  /** `<module folder>.<snake_case>`: `climate.round_results`. */
  readonly code: string;
  readonly labelKey: string;
  /** The Host Permission that opens them. */
  readonly permission: PermissionCode;
  /** What the viewer may see of them, for a Standard Scope and period; the owner checks its own rule. */
  read(ctx: OperationContext, input: { readonly scope: StandardScope; readonly period: Period }): Promise<ReleasedCellsView>;
}

export const TILE_DISPLAYS = ['number', 'trend', 'bar', 'table'] as const;
export type TileDisplay = (typeof TILE_DISPLAYS)[number];

/** A tile over a Metric: the last `months` months up to the board's date. */
export interface MetricTileDefinition {
  readonly key: string;
  readonly metric: string;
  readonly labelKey?: string;
  readonly display: TileDisplay;
  readonly months: number;
  readonly granularity: Granularity;
  readonly dimensions?: readonly string[];
  readonly filters?: Readonly<Record<string, readonly string[]>>;
  readonly compare?: 'previous_period' | 'same_period_last_year';
}

/** A tile over Released Cells, shown as released. */
export interface ReleasedTileDefinition {
  readonly key: string;
  readonly released: string;
  readonly labelKey?: string;
  readonly display: 'table';
  readonly months: number;
}

export type TileDefinition = MetricTileDefinition | ReleasedTileDefinition;

export interface BoardRegistration {
  /** `<module folder>.<snake_case>`: `insights.hr`. */
  readonly code: string;
  readonly labelKey: string;
  /** Who the board is for (`hr`, `executive`, `manager`, an area's own). */
  readonly audience: string;
  readonly permission: PermissionCode;
  readonly tiles: readonly TileDefinition[];
}

export interface RegisteredMetric {
  readonly code: string;
  readonly module: string;
  readonly labelKey: string;
  readonly versions: readonly MetricDefinition[];
}

let spine: SpineRegistration | null = null;
const factSources = new Map<string, FactSourceRegistration>();
const dimensions = new Map<string, DimensionRegistration>();
const metrics = new Map<string, { code: string; module: string; labelKey: string; versions: MetricDefinition[] }>();
const releasedCells = new Map<string, ReleasedCellsRegistration>();
const boards = new Map<string, BoardRegistration>();

const moduleOf = (code: string) => code.split('.')[0]!;

function checkCode(code: string, what: string): void {
  if (!CODE.test(code)) throw new TypeError(`A ${what} code is <module folder>.<snake_case>, not "${code}"`);
}

function checkVersion(version: number, what: string): void {
  if (!Number.isInteger(version) || version < 1) throw new TypeError(`${what} has a version that is not a whole number from 1: ${version}`);
}

function checkClass(dataClass: DataClass, what: string): void {
  if (!isDataClass(dataClass)) throw new TypeError(`${what} names an unknown Data Class "${String(dataClass)}"`);
  if ((REFUSED_CLASSES as readonly string[]).includes(dataClass)) throw new TypeError(`${what} is of class ${dataClass}, which never enters analytics`);
}

function remove<T>(map: Map<string, T>, code: string, value: T): () => void {
  return () => {
    if (map.get(code) === value) map.delete(code);
  };
}

/** Registers the Population Spine, once (by `people`). */
export function registerSpine(registration: SpineRegistration): () => void {
  checkCode(registration.code, 'spine');
  checkVersion(registration.version, `The spine ${registration.code}`);
  if (spine) throw new TypeError(`The Population Spine is registered twice (${spine.code}, ${registration.code})`);
  checkClass(registration.dataClass, `The spine ${registration.code}`);
  for (const [code, dimension] of Object.entries(registration.dimensions)) {
    if (!SPINE_VALUE.test(code)) throw new TypeError(`A spine dimension is snake_case, not "${code}"`);
    checkClass(dimension.dataClass, `The spine dimension ${code}`);
  }
  spine = registration;
  return () => {
    if (spine === registration) spine = null;
  };
}

/** Registers a Fact Source, from its owner's composition file. */
export function registerFactSource(source: FactSourceRegistration): () => void {
  const what = `The Fact Source ${source.code}`;
  if (source.kind !== undefined && source.kind !== 'fact') throw new TypeError(`${what} may only contain recorded facts`);
  checkCode(source.code, 'Fact Source');
  checkVersion(source.version, what);
  if (factSources.has(source.code)) throw new TypeError(`${what} is registered twice`);
  if (!(GRAINS as readonly string[]).includes(source.grain)) throw new TypeError(`${what} has a grain that does not exist: ${source.grain}`);
  if (!(SOURCE_SUBJECTS as readonly string[]).includes(source.subject)) throw new TypeError(`${what} is about a ${String(source.subject)}: a source is about a relationship, a Person, a Slot, a Candidacy or nobody, never a dependant`);
  if (!(RESTRICTED_BEHAVIOURS as readonly string[]).includes(source.restricted)) throw new TypeError(`${what} does not say how restricted records count`);
  for (const [name, column] of Object.entries(source.columns)) {
    if (!(COLUMN_ROLES as readonly string[]).includes(column.role)) throw new TypeError(`${what} gives ${name} a role that does not exist: ${column.role}`);
    if (!(COLUMN_TYPES as readonly string[]).includes(column.type)) throw new TypeError(`${what} gives ${name} a type that does not exist: ${column.type}`);
    if (!isDataClass(column.dataClass)) throw new TypeError(`${what} gives ${name} an unknown Data Class "${String(column.dataClass)}"`);
  }
  checkColumns(what, source.columns);
  const roles = (role: SourceColumn['role']) => Object.values(source.columns).filter(column => column.role === role).length;
  if (source.grain === 'event' && roles('date') !== 1) throw new TypeError(`${what} is an event source: it has one column of role date`);
  if (source.grain !== 'event' && (roles('from') !== 1 || roles('to') !== 1)) throw new TypeError(`${what} is an ${source.grain} source: it has one column of role from and one of role to`);
  if (source.grain === 'interval' && source.subject !== 'relationship') throw new TypeError(`${what} is an interval source: it is about a relationship`);
  if (source.subject === 'relationship' && source.columns.relationship?.role !== 'key') throw new TypeError(`${what} is about a relationship: its key column is \`relationship\``);
  if (source.subject === 'person' && source.columns.person?.role !== 'key') throw new TypeError(`${what} is about a Person: its key column is \`person\``);
  factSources.set(source.code, source);
  return remove(factSources, source.code, source);
}

/** Registers a Dimension Source, from its owner's composition file. */
export function registerDimension(dimension: DimensionRegistration): () => void {
  const what = `The Dimension Source ${dimension.code}`;
  checkCode(dimension.code, 'Dimension Source');
  checkVersion(dimension.version, what);
  if (dimensions.has(dimension.code)) throw new TypeError(`${what} is registered twice`);
  if (dimension.subject !== 'relationship') throw new TypeError(`${what} is about a relationship`);
  checkClass(dimension.dataClass, what);
  if (!(TIERS as readonly string[]).includes(dimension.tier)) throw new TypeError(`${what} has a tier the engine does not evaluate: ${dimension.tier}`);
  dimensions.set(dimension.code, dimension);
  return remove(dimensions, dimension.code, dimension);
}

/** Registers a Metric with its first Metric Definition (version 1), from its owner's composition file. */
export function registerMetric(metric: MetricRegistration): () => void {
  checkCode(metric.code, 'Metric');
  if (metrics.has(metric.code)) throw new TypeError(`The Metric ${metric.code} is registered twice`);
  checkDefinition(metric.code, metric.definition);
  if (metric.definition.version !== 1) throw new TypeError(`The Metric ${metric.code} starts at version 1; later versions are published with publishMetricVersion`);
  const entry = { code: metric.code, module: moduleOf(metric.code), labelKey: metric.labelKey, versions: [Object.freeze({ ...metric.definition })] };
  metrics.set(metric.code, entry);
  return remove(metrics, metric.code, entry);
}

/** Publishes the next immutable Metric Definition of a registered Metric. */
export function publishMetricVersion(code: string, definition: MetricDefinition): () => void {
  const entry = metrics.get(code);
  if (!entry) throw new TypeError(`The Metric ${code} is not registered: register it before publishing a version`);
  checkDefinition(code, definition);
  const next = entry.versions.length + 1;
  if (definition.version !== next) throw new TypeError(`The Metric ${code} is at version ${next - 1}: the next Definition is version ${next}, and a published one never changes`);
  const frozen = Object.freeze({ ...definition });
  entry.versions.push(frozen);
  return () => {
    if (entry.versions.at(-1) === frozen) entry.versions.pop();
  };
}

/** Registers Released Cells, from their owner's composition file. */
export function registerReleasedCells(registration: ReleasedCellsRegistration): () => void {
  checkCode(registration.code, 'Released Cells');
  if (releasedCells.has(registration.code)) throw new TypeError(`The Released Cells ${registration.code} are registered twice`);
  if (!PERMISSION.test(registration.permission)) throw new TypeError(`The Released Cells ${registration.code} name "${registration.permission}", not a Permission huvela.<resource>.<action>`);
  releasedCells.set(registration.code, registration);
  return remove(releasedCells, registration.code, registration);
}

/** Registers a Board, from its owner's composition file. */
export function registerBoard(board: BoardRegistration): () => void {
  checkCode(board.code, 'Board');
  if (boards.has(board.code)) throw new TypeError(`The Board ${board.code} is registered twice`);
  if (!PERMISSION.test(board.permission)) throw new TypeError(`The Board ${board.code} names "${board.permission}", not a Permission huvela.<resource>.<action>`);
  const keys = new Set<string>();
  for (const tile of board.tiles) {
    if (keys.has(tile.key)) throw new TypeError(`The Board ${board.code} has two tiles ${tile.key}`);
    keys.add(tile.key);
    if (!Number.isInteger(tile.months) || tile.months < 1) throw new TypeError(`The tile ${tile.key} of ${board.code} covers a whole number of months from 1`);
    if (!(TILE_DISPLAYS as readonly string[]).includes(tile.display)) throw new TypeError(`The tile ${tile.key} of ${board.code} has a display that does not exist: ${tile.display}`);
    if ('metric' in tile && !(GRANULARITIES as readonly string[]).includes(tile.granularity)) throw new TypeError(`The tile ${tile.key} of ${board.code} has a granularity that does not exist`);
  }
  boards.set(board.code, board);
  return remove(boards, board.code, board);
}

export const registeredSpine = (): SpineRegistration | null => spine;

/**
 * Puts a fake spine in place of the registered one until the returned restore is called: a seam
 * for tests of the engine, which must run whether or not `people` registered the real spine.
 * Never called by product code.
 */
export function swapSpine(registration: SpineRegistration): () => void {
  const previous = spine;
  spine = null;
  try {
    const unregister = registerSpine(registration);
    return () => {
      unregister();
      spine = previous;
    };
  }
  catch (error) {
    spine = previous;
    throw error;
  }
}

export const factSourceOf = (code: string): FactSourceRegistration | null => factSources.get(code) ?? null;

export const registeredFactSources = (): readonly FactSourceRegistration[] => [...factSources.values()];

export const dimensionOf = (code: string): DimensionRegistration | null => dimensions.get(code) ?? null;

export const metricOf = (code: string): RegisteredMetric | null => metrics.get(code) ?? null;

export const registeredMetrics = (): readonly RegisteredMetric[] => [...metrics.values()];

export const releasedCellsOf = (code: string): ReleasedCellsRegistration | null => releasedCells.get(code) ?? null;

export const registeredReleasedCells = (): readonly ReleasedCellsRegistration[] => [...releasedCells.values()];

export const boardOf = (code: string): BoardRegistration | null => boards.get(code) ?? null;

export const registeredBoards = (): readonly BoardRegistration[] => [...boards.values()];
