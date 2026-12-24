/**
 * Fake sources for the tests of the `analytics` kernel module: a Population Spine over a test-only
 * table that holds only the subject columns the access module writes the viewer's population over
 * (the coordinates stay in memory, per Organization), an interval Fact Source of employment, an
 * event Fact Source of exits, and three Metrics over them. Each test world fills its own
 * Organization's facts; a world may make a source slow, change its closure or its coverage.
 */
import { and, eq } from 'drizzle-orm';
import type { FactRow, FactSourceRegistration, MetricDefinition, SpineRegistration, SpineRow } from '../../../server/kernel/analytics';
import { swapSpine } from '../../../server/kernel/analytics/registry';
import { idColumn, tenantTable } from '../../../server/db/schema/columns';
import type { Id } from '../../../server/kernel/ids';
import { Duration } from '../../../server/kernel/quantities';
import { Instant, type LocalDate, type ManualClock } from '../../../server/kernel/time';

export const analyticsTestSpine = tenantTable('analytics_test_spine', {
  personId: idColumn('person_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
});

/** A fact with the instant it became known, for "as known at". */
export interface KnownRow {
  readonly row: FactRow;
  readonly knownFrom: Instant;
}

export interface FakeWorld {
  spine: SpineRow[];
  employment: KnownRow[];
  exits: KnownRow[];
  closedThrough: LocalDate | null;
  completeSince: LocalDate | null;
  /** Each read of the employment source moves this clock forward by that many seconds. */
  slow: { clock: ManualClock; seconds: number } | null;
  reads: number;
}

const worlds = new Map<string, FakeWorld>();

export function worldOf(organizationId: string): FakeWorld {
  let world = worlds.get(organizationId);
  if (!world) {
    world = { spine: [], employment: [], exits: [], closedThrough: null, completeSince: null, slow: null, reads: 0 };
    worlds.set(organizationId, world);
  }
  return world;
}

const known = (rows: readonly KnownRow[], asKnownAt: Instant | null) => rows.filter(item => asKnownAt === null || !Instant.isAfter(item.knownFrom, asKnownAt)).map(item => item.row);

export const fakeSpine: SpineRegistration = {
  code: 'test.spine',
  version: 1,
  subject: { person: analyticsTestSpine.personId, relationship: analyticsTestSpine.relationshipId, legalEntity: analyticsTestSpine.legalEntityId },
  subjectKind: 'test_subject',
  dataClass: 'employment',
  dimensions: {
    kind: { dataClass: 'employment', labelKey: 'huvela.test.kind' },
    counts_as_headcount: { dataClass: 'employment', labelKey: 'huvela.test.counts_as_headcount' },
  },
  supportsAsKnownAt: true,
  closedThrough: async ctx => worldOf(ctx.organization.id).closedThrough,
  coverage: async () => ({ completeSince: null }),
  async rows(ctx, { where, period }) {
    const rows = await ctx.tx.select({ relationshipId: analyticsTestSpine.relationshipId }).from(analyticsTestSpine)
      .where(and(eq(analyticsTestSpine.organizationId, ctx.organization.id), where));
    const visible = new Set(rows.map(row => row.relationshipId));
    return worldOf(ctx.organization.id).spine.filter(row => visible.has(row.relationshipId) && row.from <= period.to && (row.to === null || row.to >= period.from));
  },
};

const employmentColumns = {
  relationship: { role: 'key', type: 'id', dataClass: 'employment' },
  from: { role: 'from', type: 'date', dataClass: 'employment' },
  to: { role: 'to', type: 'date', dataClass: 'employment' },
  fte: { role: 'quantity', type: 'decimal', dataClass: 'employment' },
} as const;

export const employmentSource: FactSourceRegistration = {
  code: 'test.employment',
  version: 1,
  grain: 'interval',
  subject: 'relationship',
  columns: employmentColumns,
  closedThrough: async ctx => worldOf(ctx.organization.id).closedThrough,
  supportsAsKnownAt: true,
  coverage: async ctx => ({ completeSince: worldOf(ctx.organization.id).completeSince, notes: [] }),
  excludesKey: null,
  restricted: 'counts_in_open_tier',
  async rows(ctx, { relationshipIds, asKnownAt }) {
    const world = worldOf(ctx.organization.id);
    world.reads += 1;
    if (world.slow) world.slow.clock.advance(Duration.seconds(world.slow.seconds));
    const wanted = new Set<string>(relationshipIds);
    return known(world.employment, asKnownAt).filter(row => wanted.has(String(row.relationship)));
  },
};

export const exitsSource: FactSourceRegistration = {
  code: 'test.exits',
  version: 1,
  grain: 'event',
  subject: 'relationship',
  columns: {
    relationship: { role: 'key', type: 'id', dataClass: 'employment' },
    last_day: { role: 'date', type: 'date', dataClass: 'employment' },
    separation_class: { role: 'dimension', type: 'code', dataClass: 'employment', labelKey: 'huvela.test.separation_class' },
  },
  closedThrough: async ctx => worldOf(ctx.organization.id).closedThrough,
  supportsAsKnownAt: false,
  coverage: async () => ({ completeSince: null }),
  excludesKey: 'huvela.test.exits_excludes',
  restricted: 'counts_in_open_tier',
  async rows(ctx, { relationshipIds }) {
    const wanted = new Set<string>(relationshipIds);
    return known(worldOf(ctx.organization.id).exits, null).filter(row => wanted.has(String(row.relationship)));
  },
};

const base = {
  version: 1,
  change: 'compatible',
  changelogKey: 'huvela.test.changelog',
  filters: [],
  tier: 'open',
  zeroDenominator: 'not_applicable',
  formulaKey: 'huvela.test.formula',
} as const;

export const headcount: MetricDefinition = {
  ...base,
  aggregation: 'count',
  of: { source: 'test.employment', window: 'reference_date', kind: 'rows', where: { counts_as_headcount: ['true'] } },
  unit: 'count',
  additivity: 'semi_additive_time',
  dimensions: ['legal_entity', 'unit', 'kind'],
  filters: ['kind'],
  fixture: { query: on => ({ period: { from: on, to: on } }), expected: 6 },
};

export const turnover: MetricDefinition = {
  ...base,
  aggregation: 'rate_over_exposure',
  numerator: { source: 'test.exits', window: 'in_period', kind: 'rows' },
  denominator: { source: 'test.employment', window: 'exposure', kind: 'exposure', where: { counts_as_headcount: ['true'] } },
  scale: 100,
  unit: 'percent',
  additivity: 'non_additive',
  dimensions: ['legal_entity', 'unit', 'separation_class'],
  fixture: { query: on => ({ period: { from: on, to: on } }), expected: 0 },
};

/** Headcount that a unit of fewer than three Persons does not show. */
export const smallTeams: MetricDefinition = { ...headcount, minimumPopulation: 3, fixture: { query: on => ({ period: { from: on, to: on } }), expected: 6 } };

/** Puts the fake spine in place; returns the restore. */
export const useFakeSpine = (): (() => void) => swapSpine(fakeSpine);

/** A spine row with the coordinates the tests vary. */
export function spineRow(input: {
  relationshipId: Id;
  personId: Id;
  legalEntityId: Id;
  units: readonly string[];
  from: LocalDate;
  to?: LocalDate | null;
  kind?: string;
  restricted?: boolean;
}): SpineRow {
  return {
    relationshipId: input.relationshipId,
    personId: input.personId,
    legalEntityId: input.legalEntityId,
    establishmentId: null,
    units: input.units,
    from: input.from,
    to: input.to ?? null,
    restricted: input.restricted ?? false,
    values: { kind: input.kind ?? 'employee', counts_as_headcount: 'true' },
  };
}
