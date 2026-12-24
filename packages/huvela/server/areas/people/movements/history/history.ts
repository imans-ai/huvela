/**
 * The career history: a Person's or one relationship's Movements merged with the entries registered
 * contributors return, one chapter per relationship (a predecessor relationship is a chapter of its
 * own), filtered by Data Class and audience.
 *
 * The relationships are read through the access module (the relationship as subject) with one
 * probe field per Data Class the entries use, so the classes the viewer reads about each
 * relationship are the access module's answer, never this group's: a manager without a Grant over
 * `compensation` sees a pay change without its amounts; without `employment` nothing at all.
 *
 * Each chapter also carries its fact lanes (`./lanes.ts`): every registered fact group's periods
 * with the Movement or Import Run behind each, a group of a class the viewer does not read drawn as
 * placeholders.
 */
import { type SQL, and, asc, eq, inArray, or, sql } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import type { DataClass } from '../../../../db/schema/columns';
import { linkedPersonOf } from '../../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { getLegalEntity } from '../../../../kernel/structure';
import type { LocalDate } from '../../../../kernel/time';
import { readAboutRelationships } from '../../relationships/core/access';
import { type MovementState, type MovementType, reasonClassOf } from '../../relationships/core/domain/movement-types';
import type { RecordState } from '../../relationships/core/domain/status';
import type { RelationshipKind } from '../../relationships/core/domain/traits';
import { factGroup, registeredFactGroups } from '../../relationships/core/ports';
import { peopleMovement, peopleRelationship } from '../../relationships/core/schema';
import { placementLabels } from '../../relationships/placement/reads';
import { type Audience, type HistoryMovementInput, contributionVisible, movementEntries } from './domain/audience';
import { type HistoryLabel, type HistoryLane, factLabel, factLanes } from './lanes';
import { type ContributedEntry, historyContributors } from './ports';

/** Which screen asks: the person's own record, a manager's report page, or the Person Record of HR. */
export type HistoryView = 'self' | 'team' | 'hr';

const CAPABILITY: Readonly<Record<HistoryView, PermissionCode>> = {
  self: 'huvela.self.use',
  team: 'huvela.team.use',
  hr: 'huvela.people.view',
};
const AUDIENCE: Readonly<Record<HistoryView, Audience>> = { self: 'self', team: 'manager', hr: 'hr' };

export interface HistoryGroup {
  readonly code: string;
  readonly labelKey: string;
  /** The viewer does not read the group's class: the change is named, its values are not shown. */
  readonly hidden: boolean;
  /** The group's value after the change in words (names and copy keys, never ids or codes); empty when hidden. */
  readonly label: readonly HistoryLabel[];
}

export type HistoryEntry
  = | {
    readonly source: 'movement';
    readonly id: Id;
    readonly date: LocalDate;
    readonly type: MovementType;
    readonly state: MovementState;
    readonly reasonCode: string | null;
    readonly reasonClass: string | null;
    readonly corrected: boolean;
    readonly correction: boolean;
    readonly correctsMovementId: Id | null;
    readonly groups: readonly HistoryGroup[];
    readonly migrated: false;
  }
  | {
    readonly source: 'contribution';
    readonly id: string;
    readonly contributor: string;
    readonly date: LocalDate;
    readonly titleKey: string;
    readonly params: Readonly<Record<string, string | number>>;
    readonly migrated: boolean;
  };

/** One relationship's part of the story. */
export interface HistoryChapter {
  readonly relationshipId: Id;
  readonly legalEntity: { readonly id: Id; readonly name: string };
  readonly kind: RelationshipKind;
  readonly start: LocalDate;
  readonly end: LocalDate | null;
  readonly predecessorRelationshipId: Id | null;
  readonly entries: readonly HistoryEntry[];
  /** One lane per registered fact group, in the order a Movement writes them, with its periods. */
  readonly lanes: readonly HistoryLane[];
}

export interface CareerHistoryView {
  readonly audience: Audience;
  readonly includeAll: boolean;
  /** Oldest relationship first. */
  readonly chapters: readonly HistoryChapter[];
}

export interface HistoryInput {
  readonly personId?: Id | null;
  readonly relationshipId?: Id | null;
  /** HR only: also Corrections and cancelled Movements. */
  readonly includeAll?: boolean;
}

interface RelationshipRow {
  id: Id;
  personId: Id;
  legalEntityId: Id;
  kind: RelationshipKind;
  recordState: RecordState;
  startDate: LocalDate;
  endDate: LocalDate | null;
  predecessorRelationshipId: Id | null;
  [probe: `probe_${string}`]: number | undefined;
}

const probeKey = (dataClass: DataClass) => `probe_${dataClass}` as const;

/** The relationships the viewer reaches, each with the classes it reads about it. */
async function reachedRelationships(ctx: OperationContext, view: HistoryView, condition: SQL, classes: readonly DataClass[]): Promise<{ rows: RelationshipRow[]; classes: Map<Id, Set<DataClass>> }> {
  const probes = Object.fromEntries(classes.map(dataClass => [probeKey(dataClass), sql<number>`1`]));
  const rows = await readAboutRelationships<RelationshipRow>(ctx, {
    capability: CAPABILITY[view],
    tables: peopleRelationship,
    fields: Object.fromEntries(classes.map(dataClass => [probeKey(dataClass), [dataClass]])),
    describe: { history: view },
    query: ({ where, select }) => ctx.tx.select({
      id: peopleRelationship.id,
      personId: peopleRelationship.personId,
      legalEntityId: peopleRelationship.legalEntityId,
      kind: peopleRelationship.kind,
      recordState: peopleRelationship.recordState,
      startDate: peopleRelationship.startDate,
      endDate: peopleRelationship.endDate,
      predecessorRelationshipId: peopleRelationship.predecessorRelationshipId,
      ...probes,
      ...select,
    }).from(peopleRelationship)
      .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), condition, where))
      .orderBy(asc(peopleRelationship.startDate), asc(peopleRelationship.id)) as unknown as Promise<RelationshipRow[]>,
  });
  const readable = new Map<Id, Set<DataClass>>();
  for (const row of rows) {
    const record = row as unknown as Record<string, unknown>;
    readable.set(row.id, new Set(classes.filter(dataClass => record[probeKey(dataClass)] !== undefined)));
  }
  return { rows: rows as RelationshipRow[], classes: readable };
}

/** The career history for one screen (`view`), of a Person or of one relationship. */
async function careerHistory(ctx: OperationContext, view: HistoryView, input: HistoryInput): Promise<CareerHistoryView> {
  const audience = AUDIENCE[view];
  const includeAll = view === 'hr' && input.includeAll === true;
  const conditions: SQL[] = [];
  if (input.personId) conditions.push(eq(peopleRelationship.personId, input.personId));
  if (input.relationshipId) conditions.push(eq(peopleRelationship.id, input.relationshipId));
  if (view === 'self') {
    const self = await linkedPersonOf(ctx);
    if (self === null) return { audience, includeAll, chapters: [] };
    conditions.push(eq(peopleRelationship.personId, self));
  }
  if (conditions.length === 0) return { audience, includeAll, chapters: [] };
  const groupClasses = [...new Set<DataClass>(['employment', ...registeredFactGroups().map(group => group.dataClass)])];
  const reached = await reachedRelationships(ctx, view, and(...conditions)!, groupClasses);
  // A relationship whose `employment` the viewer does not read has no chapter; a draft or a
  // cancelled relationship is not part of anyone's story but HR's.
  const relationships = reached.rows.filter(row => reached.classes.get(row.id)?.has('employment') === true
    && (view === 'hr' || row.recordState === 'confirmed'));
  const ids = relationships.map(row => row.id);
  if (ids.length === 0) return { audience, includeAll, chapters: [] };

  const contributed: { contributor: string; entry: ContributedEntry }[] = [];
  for (const contributor of historyContributors()) {
    for (const entry of await contributor.entries(ctx, { relationshipIds: ids, audience })) contributed.push({ contributor: contributor.id, entry });
  }
  const extra = [...new Set(contributed.map(item => item.entry.dataClass))].filter(dataClass => !groupClasses.includes(dataClass));
  const classes = reached.classes;
  if (extra.length > 0) {
    const more = await reachedRelationships(ctx, view, inArray(peopleRelationship.id, ids), extra);
    for (const [id, set] of more.classes) set.forEach(dataClass => classes.get(id)?.add(dataClass));
  }
  const classesOf = (relationshipId: string): ReadonlySet<string> => classes.get(relationshipId as Id) ?? new Set();

  const movementRows = await ctx.tx.select().from(peopleMovement)
    .where(and(
      eq(peopleMovement.organizationId, ctx.organization.id),
      inArray(peopleMovement.relationshipId, ids),
      or(eq(peopleMovement.state, 'applied'), eq(peopleMovement.state, 'cancelled')),
    ));
  const inputs: HistoryMovementInput[] = movementRows.map(row => ({
    id: row.id,
    relationshipId: row.relationshipId,
    type: row.type,
    state: row.state,
    reasonCode: row.reasonCode,
    reasonClass: reasonClassOf(row.reasonCode),
    effectiveDate: row.effectiveDate,
    correctsMovementId: row.correctsMovementId,
    appliedAt: row.appliedAt,
    groups: Object.entries(row.changes as Readonly<Record<string, unknown>>).map(([code, value]) => ({ code, dataClass: factGroup(code)?.dataClass ?? 'employment', value })),
  }));
  const shown = movementEntries(inputs, { audience, includeAll, classes: classesOf });

  const entities = new Map<Id, { name: string; country: string }>();
  for (const id of new Set(relationships.map(row => row.legalEntityId))) {
    const entity = await getLegalEntity(ctx, { id });
    entities.set(id, { name: entity.displayName, country: entity.country });
  }
  const labels = placementLabels(ctx);
  const lanes = new Map<Id, HistoryLane[]>();
  for (const row of relationships) {
    lanes.set(row.id, await factLanes(ctx, {
      relationship: { id: row.id, kind: row.kind, start: row.startDate, country: entities.get(row.legalEntityId)?.country ?? null },
      groups: registeredFactGroups(),
      reads: dataClass => classesOf(row.id).has(dataClass),
      labels,
    }));
  }
  const chapters: HistoryChapter[] = [];
  for (const row of relationships) {
    const relationship = { id: row.id, kind: row.kind, start: row.startDate, country: entities.get(row.legalEntityId)?.country ?? null };
    const groupsOf = async (item: (typeof shown)[number]): Promise<HistoryGroup[]> => {
      const out: HistoryGroup[] = [];
      for (const group of item.groups) {
        const owner = factGroup(group.code);
        out.push({
          code: group.code,
          labelKey: owner?.labelKey ?? 'huvela.people.movements_history.unknown_group',
          hidden: group.hidden,
          label: group.hidden || !owner || group.value === null || group.value === undefined
            ? []
            : await factLabel(group.code, owner, group.value, item.effectiveDate as LocalDate, relationship, labels),
        });
      }
      return out;
    };
    const movements: HistoryEntry[] = [];
    for (const item of shown.filter(entry => entry.relationshipId === row.id)) {
      movements.push({
        source: 'movement',
        id: item.id as Id,
        date: item.effectiveDate as LocalDate,
        type: item.type,
        state: item.state,
        reasonCode: item.reasonCode,
        reasonClass: item.reasonClass,
        corrected: item.corrected,
        correction: item.correction,
        correctsMovementId: item.correctsMovementId as Id | null,
        groups: await groupsOf(item),
        migrated: false,
      });
    }
    const others = contributed
      .filter(item => item.entry.relationshipId === row.id && contributionVisible(item.entry, audience, classesOf(row.id)))
      .map((item): HistoryEntry => ({
        source: 'contribution',
        id: `${item.contributor}:${item.entry.id}`,
        contributor: item.contributor,
        date: item.entry.date,
        titleKey: item.entry.titleKey,
        params: item.entry.params ?? {},
        migrated: item.entry.migrated ?? false,
      }));
    chapters.push({
      relationshipId: row.id,
      legalEntity: { id: row.legalEntityId, name: entities.get(row.legalEntityId)?.name ?? '' },
      kind: row.kind,
      start: row.startDate,
      end: row.endDate,
      predecessorRelationshipId: row.predecessorRelationshipId,
      entries: [...movements, ...others].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)),
      lanes: lanes.get(row.id) ?? [],
    });
  }
  return { audience, includeAll, chapters };
}

/** The career history on the Person Record (HR, `huvela.people.view`), with the toggle for Corrections and cancelled Movements. */
export const personHistory = defineQuery('people.personHistory', async (ctx, input: { personId: Id; includeAll?: boolean }): Promise<CareerHistoryView> =>
  careerHistory(ctx, 'hr', { personId: input.personId, includeAll: input.includeAll ?? false }));

/** The history of one report, for their manager (`huvela.team.use`). */
export const reportHistory = defineQuery('people.reportHistory', async (ctx, input: { relationshipId: Id }): Promise<CareerHistoryView> =>
  careerHistory(ctx, 'team', { relationshipId: input.relationshipId }));

/** The viewer's own story (`huvela.self.use`). */
export const myHistory = defineQuery('people.myHistory', async (ctx, _input: Record<string, never>): Promise<CareerHistoryView> =>
  careerHistory(ctx, 'self', {}));

/** `history(ctx, { personId | relationshipId })`: HR's view. */
export const history = defineQuery('people.history', async (ctx, input: HistoryInput): Promise<CareerHistoryView> => careerHistory(ctx, 'hr', input));
