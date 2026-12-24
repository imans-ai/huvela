/**
 * Organisational Units (ADR 0016): one Organization-wide tree over time. A unit is open from its
 * first version's date and may close; its name, parent, type, default Cost Centre and Legal Entity
 * restriction are the Timeline `org.unit`, so the tree is read on any date and a move or a rename
 * can be dated in the future.
 *
 * Every save first takes the organisation-design lock, then checks the whole affected interval:
 * the parent exists on every date of it, the unit never becomes its own ancestor (moves already
 * planned included), the Legal Entity restriction agrees with the parent's and the children's, the
 * type is a Catalog item and the default Cost Centre is active and usable. A unit closes only when
 * nothing sits under it and nothing points at it from then on.
 */
import { type SQL, and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { recordAuditEvent } from '../../../kernel/audit';
import { catalogItems } from '../../../kernel/catalog';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id, newId } from '../../../kernel/ids';
import { defineEventType, publish } from '../../../kernel/outbox';
import { LocalDate } from '../../../kernel/time';
import { defineTimeline } from '../../../kernel/timeline';
import { centreActiveOn, findCostCentre } from './cost-centres';
import {
  type DayInterval, type ParentSpan, type UnitHistory, affectedInterval, closingBlockers, descendantsOn, findCycle, openOn, parentGap, treeOn,
} from './domain/tree';
import { type EntityFacts, checkedEntity, entitiesById } from './legal-entities';
import { notFound, optionalText, orgUnitKind, refuse, refuseWhileUsed, requiredText, structureToday, unitType } from './kinds';
import { lockOrganisationDesign } from './settings';
import { orgCostCentre, orgUnit, orgUnitVersion } from './schema';

/** The values of a unit version. */
export interface UnitValue {
  readonly name: string;
  readonly parentId: Id | null;
  readonly typeCode: string;
  readonly defaultCostCentreId: Id | null;
  readonly legalEntityId: Id | null;
}

export type VersionKind = 'change' | 'correction';

export interface UnitInput {
  readonly name: string;
  readonly parentId: Id | null;
  readonly typeCode: string;
  readonly defaultCostCentreId?: Id | null;
  readonly legalEntityId?: Id | null;
  /** The day these values take effect; for a new unit, the day it opens. */
  readonly validFrom: LocalDate;
  /** `change` (default): from `validFrom` on. `correction`: what was recorded was wrong; needs a reason. */
  readonly kind?: VersionKind;
  readonly reason?: string | null;
}

/** The change kinds `org.unit.changed.v1` carries. */
export const UNIT_CHANGES = ['created', 'changed', 'corrected', 'closed'] as const;

/** A unit was created, changed, corrected or closed, with the date it takes effect (references only). */
export const orgUnitChanged = defineEventType('org.unit.changed.v1', z.object({
  unitId: Id.schema,
  effectiveDate: LocalDate.schema,
  change: z.enum(UNIT_CHANGES),
}));

export const unitTimeline = defineTimeline({
  name: 'org.unit',
  table: orgUnitVersion,
  subject: orgUnitKind,
});

// ---------------------------------------------------------------------------------------------
// Loading the tree

type UnitRow = typeof orgUnit.$inferSelect;

interface VersionRow extends ParentSpan {
  readonly value: UnitValue;
}

interface Loaded extends UnitHistory {
  readonly rows: ReadonlyMap<Id, UnitRow>;
  readonly versions: readonly VersionRow[];
}

const valueOf = (row: UnitValue): UnitValue => ({
  name: row.name,
  parentId: row.parentId,
  typeCode: row.typeCode,
  defaultCostCentreId: row.defaultCostCentreId,
  legalEntityId: row.legalEntityId,
});

/** Every unit of the Organization and every version row believed now. */
async function loadUnits(ctx: OperationContext): Promise<Loaded> {
  const units = await ctx.tx.select().from(orgUnit).where(eq(orgUnit.organizationId, ctx.organization.id));
  const versions = await ctx.tx.select().from(orgUnitVersion)
    .where(and(eq(orgUnitVersion.organizationId, ctx.organization.id), isNull(orgUnitVersion.supersededAt)))
    .orderBy(asc(orgUnitVersion.validFrom));
  return {
    rows: new Map(units.map(unit => [unit.id, unit])),
    units: units.map(unit => ({ unitId: unit.id, openedOn: unit.openedOn, closedOn: unit.closedOn })),
    versions: versions.map(row => ({ unitId: row.subjectId, parentId: row.parentId, from: row.validFrom, to: row.validTo, value: valueOf(row) })),
  };
}

const covers = (interval: DayInterval, date: LocalDate) => interval.from <= date && (interval.to === null || date < interval.to);

/** The version of a unit in force on a date, if it is open then. */
function versionOn(loaded: Loaded, unitId: Id, date: LocalDate): VersionRow | null {
  const unit = loaded.rows.get(unitId);
  if (!unit || !openOn({ unitId, openedOn: unit.openedOn, closedOn: unit.closedOn }, date)) return null;
  return loaded.versions.find(version => version.unitId === unitId && covers(version, date)) ?? null;
}

/** A unit of the Organization, or `not_found`. */
async function findUnit(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<UnitRow> {
  const query = ctx.tx.select().from(orgUnit).where(and(eq(orgUnit.organizationId, ctx.organization.id), eq(orgUnit.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw notFound('org_unit');
  return row;
}

// ---------------------------------------------------------------------------------------------
// Checking a version

async function normalise(ctx: CommandContext, input: UnitInput): Promise<{ value: UnitValue; entity: EntityFacts | null }> {
  const entity = await checkedEntity(ctx, input.legalEntityId);
  const value: UnitValue = {
    name: requiredText(input.name, 'name'),
    parentId: input.parentId ?? null,
    typeCode: requiredText(input.typeCode, 'typeCode'),
    defaultCostCentreId: input.defaultCostCentreId ?? null,
    legalEntityId: entity?.id ?? null,
  };
  const types = await catalogItems(ctx, { kind: unitType.key, on: input.validFrom, legalEntityId: value.legalEntityId });
  if (!types.items.some(item => item.code === value.typeCode)) throw refuse('invalid_input', 'unit_type_unknown', ['typeCode']);
  if (value.defaultCostCentreId) {
    const centre = await findCostCentre(ctx, value.defaultCostCentreId).catch(() => {
      throw refuse('invalid_input', 'cost_centre_unknown', ['defaultCostCentreId']);
    });
    if (!centreActiveOn(centre, input.validFrom)) throw refuse('domain_rule_violated', 'cost_centre_inactive', ['defaultCostCentreId']);
    if (centre.legalEntityId && value.legalEntityId && centre.legalEntityId !== value.legalEntityId) {
      throw refuse('domain_rule_violated', 'cost_centre_of_another_legal_entity', ['defaultCostCentreId']);
    }
  }
  return { value, entity };
}

/** The tree rules over the interval the write rewrites. */
function checkTree(loaded: Loaded, unitId: Id, value: UnitValue, interval: DayInterval): void {
  const proposal = { unitId, parentId: value.parentId, ...interval };
  if (value.parentId === null) {
    const otherRoot = loaded.versions.some(version => version.unitId !== unitId
      && version.parentId === null
      && versionOn(loaded, version.unitId, interval.from) === version);
    if (otherRoot) throw refuse('domain_rule_violated', 'second_root', ['parentId']);
    return;
  }
  const gap = parentGap(loaded, proposal);
  if (gap !== null) throw refuse('domain_rule_violated', 'parent_not_open', ['parentId'], { on: gap });
  const cycle = findCycle(loaded, proposal);
  if (cycle) throw refuse('domain_rule_violated', 'unit_cycle', ['parentId'], { on: cycle.date });
  const parent = versionOn(loaded, value.parentId, interval.from);
  if (parent?.value.legalEntityId && parent.value.legalEntityId !== value.legalEntityId) {
    throw refuse('domain_rule_violated', 'legal_entity_of_parent', ['legalEntityId']);
  }
}

function checkChildren(loaded: Loaded, unitId: Id, value: UnitValue, from: LocalDate): void {
  if (value.legalEntityId === null) return;
  const children = [...treeOn(loaded, from)].filter(([, parent]) => parent === unitId).map(([child]) => child);
  const differing = children.some(child => versionOn(loaded, child, from)?.value.legalEntityId !== value.legalEntityId);
  if (differing) throw refuse('domain_rule_violated', 'legal_entity_of_children', ['legalEntityId']);
}

// ---------------------------------------------------------------------------------------------
// Commands

async function createUnit(ctx: CommandContext, id: Id, input: UnitInput): Promise<Id> {
  const { value } = await normalise(ctx, input);
  const loaded = await loadUnits(ctx);
  checkTree(loaded, id, value, { from: input.validFrom, to: null });
  await ctx.tx.insert(orgUnit).values({ id, organizationId: ctx.organization.id, openedOn: input.validFrom });
  await recordAuditEvent(ctx, { action: 'org.unit.created', subject: { kind: orgUnitKind, id, ...(value.legalEntityId ? { legalEntityId: value.legalEntityId } : {}) } });
  await unitTimeline.change(ctx, { subjectId: id, from: input.validFrom, value });
  await publish(ctx, orgUnitChanged, { subject: { kind: orgUnitKind, id }, data: { unitId: id, effectiveDate: input.validFrom, change: 'created' } });
  return id;
}

async function changeUnit(ctx: CommandContext, row: UnitRow, input: UnitInput): Promise<void> {
  const kind = input.kind ?? 'change';
  const reason = optionalText(input.reason);
  if (kind === 'correction' && !reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  if (input.validFrom < row.openedOn || (row.closedOn !== null && input.validFrom >= row.closedOn)) {
    throw refuse('domain_rule_violated', 'outside_unit_life', ['validFrom'], { openedOn: row.openedOn, closedOn: row.closedOn ?? '' });
  }
  const { value } = await normalise(ctx, input);
  const loaded = await loadUnits(ctx);
  const interval = affectedInterval(loaded.versions, row.id, kind, input.validFrom);
  checkTree(loaded, row.id, value, interval);
  checkChildren(loaded, row.id, value, input.validFrom);
  if (kind === 'correction') await unitTimeline.correct(ctx, { subjectId: row.id, from: input.validFrom, value, reason: reason! });
  else await unitTimeline.change(ctx, { subjectId: row.id, from: input.validFrom, value, ...(reason ? { reason } : {}) });
  await ctx.tx.update(orgUnit).set({ version: sql`${orgUnit.version} + 1` }).where(eq(orgUnit.id, row.id));
  await publish(ctx, orgUnitChanged, {
    subject: { kind: orgUnitKind, id: row.id },
    data: { unitId: row.id, effectiveDate: input.validFrom, change: kind === 'correction' ? 'corrected' : 'changed' },
  });
}

/**
 * Saves a unit version. Without `id` it creates a unit that opens on `validFrom` (`newId` chooses
 * its id, for the demo and import); with `id` and the version last read it records a Change from
 * `validFrom` (a future date is allowed) or a Correction.
 */
export const saveUnit = defineCommand('org.saveUnit', async (ctx, input: UnitInput & { id?: Id; newId?: Id }): Promise<UnitDetail> => {
  await lockOrganisationDesign(ctx);
  if (!input.id) {
    const id = await createUnit(ctx, input.newId ?? newId(), input);
    return detailOf(ctx, id, input.validFrom);
  }
  const row = await findUnit(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  await changeUnit(ctx, row, input);
  return detailOf(ctx, row.id, input.validFrom);
});

async function close(ctx: CommandContext, row: UnitRow, on: LocalDate, reason: string | null): Promise<void> {
  if (row.closedOn !== null) throw refuse('domain_rule_violated', 'unit_already_closed', null);
  if (on <= row.openedOn) throw refuse('domain_rule_violated', 'close_before_opening', ['on'], { openedOn: row.openedOn });
  const loaded = await loadUnits(ctx);
  if (closingBlockers(loaded, row.id, on).length > 0) throw refuse('domain_rule_violated', 'unit_has_children', ['on']);
  if (loaded.versions.some(version => version.unitId === row.id && version.from >= on)) {
    throw refuse('domain_rule_violated', 'unit_has_later_changes', ['on']);
  }
  await refuseWhileUsed(ctx, 'unit', row.id, on);
  await ctx.tx.update(orgUnit).set({ closedOn: on, version: sql`${orgUnit.version} + 1` }).where(eq(orgUnit.id, row.id));
  const current = versionOn(loaded, row.id, LocalDate.addDays(on, -1));
  await recordAuditEvent(ctx, {
    action: 'org.unit.closed',
    subject: { kind: orgUnitKind, id: row.id, ...(current?.value.legalEntityId ? { legalEntityId: current.value.legalEntityId } : {}) },
    ...(reason ? { reason } : {}),
    changes: [{ table: orgUnit, id: row.id, fields: [{ column: orgUnit.closedOn, from: null, to: on }] }],
  });
  await publish(ctx, orgUnitChanged, { subject: { kind: orgUnitKind, id: row.id }, data: { unitId: row.id, effectiveDate: on, change: 'closed' } });
}

/**
 * Closes a unit from `on` (its first day closed). Refused while a unit still sits under it on or
 * after that date, while a version of it starts then or later, or while the usage port says
 * anything points at it from then on.
 */
export const closeUnit = defineCommand('org.closeUnit', async (ctx, input: { id: Id; on: LocalDate; reason?: string | null }): Promise<UnitDetail> => {
  await lockOrganisationDesign(ctx);
  const row = await findUnit(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  await close(ctx, row, input.on, optionalText(input.reason));
  return detailOf(ctx, row.id, LocalDate.addDays(input.on, -1));
});

/** For the structure operations: the unit's values in force on a date, or a typed refusal. */
export async function unitValueOn(ctx: OperationContext, id: Id, on: LocalDate, field: string): Promise<UnitValue> {
  const loaded = await loadUnits(ctx);
  const version = versionOn(loaded, id, on);
  if (!version) throw refuse('domain_rule_violated', 'unit_not_open', [field], { on });
  return version.value;
}

/** For the structure operations: changes a unit from a date without a version check (the plan was checked as a whole). */
export async function changeUnitOn(ctx: CommandContext, id: Id, value: UnitValue, on: LocalDate, reason: string | null): Promise<void> {
  const row = await findUnit(ctx, id, { lock: true });
  await changeUnit(ctx, row, { ...value, validFrom: on, kind: 'change', reason });
}

/** For the structure operations: creates a unit. */
export async function createUnitOn(ctx: CommandContext, input: UnitInput & { newId?: Id }): Promise<Id> {
  return createUnit(ctx, input.newId ?? newId(), input);
}

/** For the structure operations: closes a unit without a version check. */
export async function closeUnitOn(ctx: CommandContext, id: Id, on: LocalDate, reason: string | null): Promise<void> {
  await close(ctx, await findUnit(ctx, id, { lock: true }), on, reason);
}

// ---------------------------------------------------------------------------------------------
// Queries

export interface UnitNode {
  readonly id: Id;
  readonly parentId: Id | null;
  readonly name: string;
  readonly typeCode: string;
  readonly legalEntityId: Id | null;
  readonly legalEntityName: string | null;
  readonly defaultCostCentreId: Id | null;
  readonly defaultCostCentreCode: string | null;
  readonly defaultCostCentreName: string | null;
  readonly openedOn: LocalDate;
  readonly closedOn: LocalDate | null;
  /** 0 for the root. */
  readonly depth: number;
  readonly childCount: number;
  /** The first later date on which this unit changes or closes, if any is recorded. */
  readonly nextChangeOn: LocalDate | null;
  readonly version: number;
}

/** Something recorded for after the date read. */
export interface UpcomingChange {
  readonly unitId: Id;
  readonly name: string;
  readonly on: LocalDate;
  readonly kind: 'opens' | 'changes' | 'closes';
}

/** What happens to the tree on one date: how many units open, change or close. */
export interface TreeChange {
  readonly on: LocalDate;
  readonly opens: number;
  readonly changes: number;
  readonly closes: number;
}

export interface UnitTree {
  readonly on: LocalDate;
  /** Depth first, siblings by name. */
  readonly units: readonly UnitNode[];
  /** What is already recorded for later dates, earliest first. */
  readonly upcoming: readonly UpcomingChange[];
  /** Every date on which the tree changes, past and future, earliest first: the ticks of an "as of" control. */
  readonly changes: readonly TreeChange[];
}

export interface UnitHistoryRow extends UnitValue {
  readonly from: LocalDate;
  readonly to: LocalDate | null;
  readonly parentName: string | null;
  readonly defaultCostCentreCode: string | null;
  readonly legalEntityName: string | null;
  readonly kind: VersionKind;
  readonly reason: string | null;
  readonly recordedAt: string;
  /** Starts after today. */
  readonly scheduled: boolean;
}

export interface UnitDetail {
  readonly id: Id;
  readonly on: LocalDate;
  readonly openedOn: LocalDate;
  readonly closedOn: LocalDate | null;
  readonly version: number;
  /** The node on `on`; `null` when the unit is not open then. */
  readonly node: UnitNode | null;
  /** The ancestors on `on`, root first. */
  readonly path: readonly { readonly id: Id; readonly name: string }[];
  readonly children: readonly { readonly id: Id; readonly name: string }[];
  readonly history: readonly UnitHistoryRow[];
}

interface Labels {
  readonly entities: Map<Id, EntityFacts>;
  readonly centres: Map<Id, { code: string; name: string }>;
}

async function labels(ctx: OperationContext): Promise<Labels> {
  const centres = await ctx.tx.select({ id: orgCostCentre.id, code: orgCostCentre.code, name: orgCostCentre.name }).from(orgCostCentre)
    .where(eq(orgCostCentre.organizationId, ctx.organization.id));
  return { entities: await entitiesById(ctx), centres: new Map(centres.map(centre => [centre.id, centre])) };
}

function nodesOn(loaded: Loaded, names: Labels, on: LocalDate, legalEntityId: Id | null): UnitNode[] {
  const tree = treeOn(loaded, on);
  const usable = (id: Id) => {
    const restriction = versionOn(loaded, id, on)?.value.legalEntityId ?? null;
    return legalEntityId === null || restriction === null || restriction === legalEntityId;
  };
  const children = new Map<Id | null, Id[]>();
  for (const [id, parent] of tree) children.set(parent, [...(children.get(parent) ?? []), id]);
  const nameOf = (id: Id) => versionOn(loaded, id, on)?.value.name ?? '';
  const nodes: UnitNode[] = [];
  const visit = (id: Id, depth: number) => {
    if (!usable(id)) return;
    const version = versionOn(loaded, id, on)!;
    const row = loaded.rows.get(id)!;
    const kids = [...(children.get(id) ?? [])].filter(usable).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
    const later = loaded.versions.filter(item => item.unitId === id && item.from > on).map(item => item.from);
    if (row.closedOn !== null && row.closedOn > on) later.push(row.closedOn);
    const centre = version.value.defaultCostCentreId ? names.centres.get(version.value.defaultCostCentreId) : undefined;
    nodes.push({
      id,
      parentId: version.value.parentId,
      name: version.value.name,
      typeCode: version.value.typeCode,
      legalEntityId: version.value.legalEntityId,
      legalEntityName: version.value.legalEntityId ? names.entities.get(version.value.legalEntityId)?.name ?? null : null,
      defaultCostCentreId: version.value.defaultCostCentreId,
      defaultCostCentreCode: centre?.code ?? null,
      defaultCostCentreName: centre?.name ?? null,
      openedOn: row.openedOn,
      closedOn: row.closedOn,
      depth,
      childCount: kids.length,
      nextChangeOn: later.sort()[0] ?? null,
      version: row.version,
    });
    for (const kid of kids) visit(kid, depth + 1);
  };
  const roots = [...tree].filter(([, parent]) => parent === null || !tree.has(parent)).map(([id]) => id);
  for (const root of roots.sort((a, b) => nameOf(a).localeCompare(nameOf(b)))) visit(root, 0);
  return nodes;
}

function upcomingAfter(loaded: Loaded, on: LocalDate): UpcomingChange[] {
  const found: UpcomingChange[] = [];
  for (const row of loaded.rows.values()) {
    const name = (date: LocalDate) => versionOn(loaded, row.id, date)?.value.name ?? '';
    if (row.openedOn > on) found.push({ unitId: row.id, name: name(row.openedOn), on: row.openedOn, kind: 'opens' });
    for (const version of loaded.versions) {
      if (version.unitId === row.id && version.from > on && version.from > row.openedOn) {
        found.push({ unitId: row.id, name: version.value.name, on: version.from, kind: 'changes' });
      }
    }
    if (row.closedOn !== null && row.closedOn > on) found.push({ unitId: row.id, name: name(LocalDate.addDays(row.closedOn, -1)), on: row.closedOn, kind: 'closes' });
  }
  return found.sort((a, b) => a.on.localeCompare(b.on) || a.name.localeCompare(b.name));
}

/** The dates the tree changes on, with what happens: a unit opens, a later version starts, or a unit closes. */
function changesOf(loaded: Loaded): TreeChange[] {
  const byDate = new Map<LocalDate, { opens: number; changes: number; closes: number }>();
  const on = (date: LocalDate) => {
    const found = byDate.get(date) ?? { opens: 0, changes: 0, closes: 0 };
    byDate.set(date, found);
    return found;
  };
  for (const row of loaded.rows.values()) {
    on(row.openedOn).opens += 1;
    if (row.closedOn !== null) on(row.closedOn).closes += 1;
  }
  for (const version of loaded.versions) {
    const opened = loaded.rows.get(version.unitId)?.openedOn;
    if (opened !== undefined && version.from > opened) on(version.from).changes += 1;
  }
  return [...byDate].map(([date, counts]) => ({ on: date, ...counts })).sort((a, b) => a.on.localeCompare(b.on));
}

/** The unit tree on a date (today by default): the open units, depth first; for one Legal Entity, its own and unrestricted units. */
export const unitTree = defineQuery('org.unitTree', async (ctx, input: { on?: LocalDate | null; legalEntityId?: Id | null }): Promise<UnitTree> => {
  const on = input.on ?? structureToday(ctx);
  const loaded = await loadUnits(ctx);
  return { on, units: nodesOn(loaded, await labels(ctx), on, input.legalEntityId ?? null), upcoming: upcomingAfter(loaded, on), changes: changesOf(loaded) };
});

async function detailOf(ctx: OperationContext, id: Id, on: LocalDate): Promise<UnitDetail> {
  const loaded = await loadUnits(ctx);
  const row = loaded.rows.get(id);
  if (!row) throw notFound('org_unit');
  const names = await labels(ctx);
  const today = structureToday(ctx);
  const nameOn = (unit: Id, date: LocalDate) => versionOn(loaded, unit, date)?.value.name ?? null;
  const path: { id: Id; name: string }[] = [];
  let parent = versionOn(loaded, id, on)?.value.parentId ?? null;
  while (parent !== null && path.length <= loaded.rows.size) {
    path.unshift({ id: parent, name: nameOn(parent, on) ?? '' });
    parent = versionOn(loaded, parent, on)?.value.parentId ?? null;
  }
  const children = [...treeOn(loaded, on)]
    .filter(([, unitParent]) => unitParent === id)
    .map(([child]) => ({ id: child, name: nameOn(child, on) ?? '' }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const history = await unitTimeline.history(ctx, { subjectId: id });
  return {
    id,
    on,
    openedOn: row.openedOn,
    closedOn: row.closedOn,
    version: row.version,
    node: nodesOn(loaded, names, on, null).find(node => node.id === id) ?? null,
    path,
    children,
    history: history.rows.map((entry) => {
      const value = valueOf(entry.value);
      return {
        ...value,
        from: entry.from,
        to: entry.to,
        parentName: value.parentId ? nameOn(value.parentId, entry.from) : null,
        defaultCostCentreCode: value.defaultCostCentreId ? names.centres.get(value.defaultCostCentreId)?.code ?? null : null,
        legalEntityName: value.legalEntityId ? names.entities.get(value.legalEntityId)?.name ?? null : null,
        kind: entry.kind,
        reason: entry.reason,
        recordedAt: entry.recordedAt,
        scheduled: entry.from > today,
      };
    }),
  };
}

/** One unit on a date (today by default): its values, path, children and the whole history of its versions. */
export const getUnit = defineQuery('org.unit', async (ctx, input: { id: Id; on?: LocalDate | null }): Promise<UnitDetail> =>
  detailOf(ctx, input.id, input.on ?? structureToday(ctx)),
);

/** The units asked and every unit under them on a date (each once, open units only). */
export const unitDescendants = defineQuery('org.unitDescendants', async (ctx, input: { unitIds: readonly Id[]; on: LocalDate }): Promise<Id[]> =>
  descendantsOn(await loadUnits(ctx), input.unitIds, input.on),
);

/**
 * A query predicate for another module's list: `column` is one of the units asked or a unit under
 * them on the date. Matches nothing when there is none.
 */
export async function unitDescendantsWhere(ctx: OperationContext, input: { unitIds: readonly Id[]; on: LocalDate; column: AnyPgColumn }): Promise<SQL> {
  const ids = await unitDescendants(ctx, { unitIds: input.unitIds, on: input.on });
  return ids.length === 0 ? sql`false` : inArray(input.column, ids);
}
