/**
 * The one visibility rule of the `goals` area (ADR 0114): every query, count, list and read of the
 * area asks `visibleGoalsWhere(ctx, lens)` which goals the viewer may see, and `visibleGoals(ctx,
 * lens)` reads them with the projection each viewer gets. Callers of the entry point never pass a
 * lens: each read names its own.
 *
 * Built from the table of `./domain/visibility.ts`: for each relation a viewer may stand in to a
 * goal (owner, Accountable, management chain today, Contributor or Reporter, named viewer, member
 * of the owning unit, Steward, confidential holder, colleague) one SQL condition, combined per
 * owner kind and level exactly as the table says, so that the predicate and the projection cannot
 * disagree. A person goal is `performance` data: the rows it says are seen in full are read again
 * through the access module (`readWithAccess`, capability `huvela.goals.use`, then
 * `huvela.goals.manage` for a Steward), which removes what the rule a row is read under does not
 * carry, keeps a Grant from opening one's own goal, and writes the access log; a row whose
 * definition it removed is seen in the colleague projection where the goal is
 * `organization`-visible, and not at all otherwise.
 *
 * A Contributor or Reporter reaches a goal through the area's Involvement Rule (`goals.participation`,
 * `./involvement.ts`), dated; a named viewer likewise (only on a confidential goal). A Steward's
 * reach is their Grant's: `population` for a person goal, `scopesOf` for a collective one.
 */
import type { PermissionCode } from '@imans/app-kit';
import { type SQL, and, eq, getTableColumns, inArray, or, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { getUnit, unitDescendants } from '../../org';
import { accessContext, population, readWithAccess, scopesOf } from '../../../kernel/access';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import type { LocalDate } from '../../../kernel/time';
import { GOALS_CONFIDENTIAL, GOALS_MANAGE, GOALS_USE, goalKind } from '../cycles/kinds';
import { VISIBILITIES } from './domain/model';
import { FULL_AUDIENCE, GOAL_READERS, type GoalReader, type GoalView, viewFor } from './domain/visibility';
import { goalsContributor, goalsGoal, goalsKeyResult, goalsNamedViewer } from './schema';

/** Which goals a read asks about; what the viewer sees of them is the visibility rule's. */
export type GoalLens
  = | { readonly kind: 'goal'; readonly goalId: Id }
    | { readonly kind: 'goals'; readonly goalIds: readonly Id[] }
    /** The goals the viewer owns, is Accountable for, contributes to or reports for. */
    | { readonly kind: 'mine'; readonly cycleId?: Id | null }
    /** The goals owned by one Person's relationships (the Person Record tab). */
    | { readonly kind: 'person'; readonly personId: Id }
    /** The Organization's and units' goals of a cycle, the units under `unitId` when given. */
    | { readonly kind: 'collective'; readonly cycleId: Id; readonly unitId?: Id | null };

export type GoalBaseRow = Omit<typeof goalsGoal.$inferSelect, 'title' | 'description' | 'ambition' | 'weight' | 'cancelReason' | 'disagreementNote'>;

/** The definition columns of a goal, `performance` for a person goal. */
export interface GoalDefinitionFields {
  readonly title: string;
  readonly description: string | null;
  readonly ambition: 'committed' | 'aspirational';
  readonly weight: string | null;
  readonly cancelReason: string | null;
  readonly disagreementNote: string | null;
}

/** A goal the viewer sees: its row, how they see it and the relations they stand in. */
export interface VisibleGoal {
  readonly row: GoalBaseRow & GoalDefinitionFields;
  readonly view: Exclude<GoalView, 'none'>;
  readonly readers: readonly GoalReader[];
}

/** What a viewer is, for the conditions: their Person, relationships, units with the units above, and Permissions. */
interface Viewer {
  readonly personId: Id | null;
  readonly relationshipIds: readonly Id[];
  readonly unitLine: readonly Id[];
  readonly today: LocalDate;
}

async function viewerOf(ctx: OperationContext): Promise<Viewer> {
  const context = await accessContext(ctx);
  const on = context.today;
  const units = new Set<Id>();
  for (const relationshipId of context.relationshipIds) {
    for (const unitId of await people(ctx).unitsOf(ctx, { relationshipId, on })) {
      units.add(unitId);
      const detail = await getUnit(ctx, { id: unitId, on }).catch(() => null);
      for (const above of detail?.path ?? []) units.add(above.id);
    }
  }
  return { personId: context.personId, relationshipIds: context.relationshipIds, unitLine: [...units], today: on };
}

const FALSE = sql`false`;
const isPerson = sql`${goalsGoal.ownerKind} = 'relationship'`;
const flag = (condition: SQL) => sql<boolean>`coalesce(${condition}, false)`;

const PERSON_SUBJECT = {
  person: goalsGoal.ownerPersonId,
  relationship: goalsGoal.ownerRelationshipId,
  legalEntity: goalsGoal.ownerLegalEntityId,
  record: goalsGoal.id,
};

/** The condition of each relation a viewer may stand in to a goal, over `goals_goal`. */
async function readerConditions(ctx: OperationContext, viewer: Viewer): Promise<Record<GoalReader, SQL>> {
  const canUse = ctx.can(GOALS_USE);
  const me = viewer.personId;
  const linked = canUse && me !== null;
  const asManager = canUse && viewer.relationshipIds.length > 0;
  const chainOf = async (column: AnyPgColumn) => people(ctx).reportingLineWhere(ctx, {
    managerRelationshipIds: viewer.relationshipIds,
    on: viewer.today,
    column,
  });
  const current = (from: AnyPgColumn, to: AnyPgColumn) =>
    sql`${from} <= ${viewer.today} and (${to} is null or ${to} > ${viewer.today})`;
  const involved = linked
    ? or(
      inArray(goalsGoal.id, ctx.tx.select({ id: goalsContributor.goalId }).from(goalsContributor).where(and(
        eq(goalsContributor.organizationId, ctx.organization.id),
        viewer.unitLine.length > 0
          ? sql`(${goalsContributor.personId} = ${me} or ${inArray(goalsContributor.unitId, [...viewer.unitLine])})`
          : sql`${goalsContributor.personId} = ${me}`,
        current(goalsContributor.validFrom, goalsContributor.validTo),
      ))),
      inArray(goalsGoal.id, ctx.tx.select({ id: goalsKeyResult.goalId }).from(goalsKeyResult).where(and(
        eq(goalsKeyResult.organizationId, ctx.organization.id),
        sql`${goalsKeyResult.reporterPersonId} = ${me}`,
      ))),
    )!
    : FALSE;
  const namedViewer = linked
    ? inArray(goalsGoal.id, ctx.tx.select({ id: goalsNamedViewer.goalId }).from(goalsNamedViewer).where(and(
        eq(goalsNamedViewer.organizationId, ctx.organization.id),
        sql`${goalsNamedViewer.personId} = ${me}`,
        current(goalsNamedViewer.validFrom, goalsNamedViewer.validTo),
      )))
    : FALSE;
  const grantReach = async (capability: PermissionCode): Promise<SQL> => {
    if (!ctx.can(capability)) return FALSE;
    const person = await population(ctx, { capability, subject: PERSON_SUBJECT });
    const collective = (await scopesOf(ctx, { capability })).where({ unit: goalsGoal.ownerUnitId });
    return sql`(case when ${isPerson} then ${flag(person)} else ${flag(collective)} end)`;
  };
  return {
    owner: linked ? sql`${goalsGoal.ownerPersonId} = ${me}` : FALSE,
    accountable: linked ? sql`(not ${isPerson} and ${goalsGoal.accountablePersonId} = ${me})` : FALSE,
    chain: asManager
      ? sql`(case when ${isPerson} then ${flag(await chainOf(goalsGoal.ownerRelationshipId))} else ${flag(await chainOf(goalsGoal.accountableRelationshipId))} end)`
      : FALSE,
    involved,
    named_viewer: namedViewer,
    unit_member: canUse && viewer.unitLine.length > 0
      ? sql`(${goalsGoal.ownerKind} = 'org_unit' and ${inArray(goalsGoal.ownerUnitId, [...viewer.unitLine])})`
      : FALSE,
    steward: await grantReach(GOALS_MANAGE),
    confidential_holder: await grantReach(GOALS_CONFIDENTIAL),
    colleague: canUse ? sql`true` : FALSE,
  };
}

/** The audience condition from the table: for each owner group and level, any reader that sees it. */
function audienceOf(readers: Record<GoalReader, SQL>): SQL {
  const parts: SQL[] = [];
  for (const group of ['person', 'collective'] as const) {
    for (const level of VISIBILITIES) {
      const seen = FULL_AUDIENCE[group][level].map(reader => flag(readers[reader]));
      parts.push(sql`(${group === 'person' ? isPerson : sql`not ${isPerson}`} and ${goalsGoal.visibility} = ${level} and (${sql.join(seen, sql` or `)}))`);
    }
  }
  parts.push(sql`(${isPerson} and ${goalsGoal.visibility} = 'organization' and ${flag(readers.colleague)})`);
  return sql`(${sql.join(parts, sql` or `)})`;
}

async function lensOf(ctx: OperationContext, lens: GoalLens, readers: Record<GoalReader, SQL>, viewer: Viewer): Promise<SQL> {
  switch (lens.kind) {
    case 'goal':
      return eq(goalsGoal.id, lens.goalId);
    case 'goals':
      return lens.goalIds.length === 0 ? FALSE : inArray(goalsGoal.id, [...lens.goalIds]);
    case 'mine': {
      const mine = sql`(${flag(readers.owner)} or ${flag(readers.accountable)} or ${flag(readers.involved)})`;
      return lens.cycleId ? sql`(${mine} and ${goalsGoal.cycleId} = ${lens.cycleId})` : mine;
    }
    case 'person':
      return eq(goalsGoal.ownerPersonId, lens.personId);
    case 'collective': {
      const inCycle = sql`(not ${isPerson} and ${goalsGoal.cycleId} = ${lens.cycleId})`;
      if (!lens.unitId) return inCycle;
      const units = await unitDescendants(ctx, { unitIds: [lens.unitId], on: viewer.today });
      return units.length === 0 ? FALSE : sql`(${inCycle} and ${inArray(goalsGoal.ownerUnitId, units)})`;
    }
  }
}

/** The goals a viewer may see in a lens, as a condition over `goals_goal`: what every count and list of the area filters by. */
export async function visibleGoalsWhere(ctx: OperationContext, lens: GoalLens): Promise<SQL> {
  const viewer = await viewerOf(ctx);
  const readers = await readerConditions(ctx, viewer);
  return sql`(${eq(goalsGoal.organizationId, ctx.organization.id)} and ${await lensOf(ctx, lens, readers, viewer)} and ${audienceOf(readers)})`;
}

const DEFINITION = {
  title: goalsGoal.title,
  description: goalsGoal.description,
  ambition: goalsGoal.ambition,
  weight: goalsGoal.weight,
  cancelReason: goalsGoal.cancelReason,
  disagreementNote: goalsGoal.disagreementNote,
};

/** The definition of person goals through the access module, for those it lets the viewer read in full. */
async function definitionsWithAccess(ctx: OperationContext, capability: PermissionCode, ids: readonly Id[], logAllClasses: boolean): Promise<Map<Id, GoalDefinitionFields>> {
  const out = new Map<Id, GoalDefinitionFields>();
  if (ids.length === 0 || !ctx.can(capability)) return out;
  const rows = await readWithAccess(ctx, {
    capability,
    subjectKind: goalKind,
    logAllClasses,
    subject: PERSON_SUBJECT,
    tables: goalsGoal,
    describe: { goalIds: [...ids] },
    query: async ({ where, select }) => ctx.tx.select({ id: goalsGoal.id, ...DEFINITION, ...select }).from(goalsGoal)
      .where(and(eq(goalsGoal.organizationId, ctx.organization.id), inArray(goalsGoal.id, [...ids]), isPerson, where)),
  });
  for (const row of rows) {
    if (row.accessHidden.includes('title')) continue;
    out.set(row.id, {
      title: row.title ?? '',
      description: row.description ?? null,
      ambition: row.ambition ?? 'committed',
      weight: row.weight ?? null,
      cancelReason: row.cancelReason ?? null,
      disagreementNote: row.disagreementNote ?? null,
    });
  }
  return out;
}

/**
 * The goals a viewer sees in a lens, each with the projection they get (`full` or `colleague`)
 * and the relations they stand in. Every read of the area comes here.
 */
export async function visibleGoals(ctx: OperationContext, lens: GoalLens, options: { readonly logAllClasses?: boolean } = {}): Promise<VisibleGoal[]> {
  const viewer = await viewerOf(ctx);
  const readers = await readerConditions(ctx, viewer);
  const where = sql`(${eq(goalsGoal.organizationId, ctx.organization.id)} and ${await lensOf(ctx, lens, readers, viewer)} and ${audienceOf(readers)})`;
  const flags = Object.fromEntries(GOAL_READERS.map(reader => [reader, flag(readers[reader])])) as Record<GoalReader, SQL<boolean>>;
  const { title: _title, description: _description, ambition: _ambition, weight: _weight, cancelReason: _cancelReason, disagreementNote: _disagreement, ...base } = getTableColumns(goalsGoal);
  const rows = await ctx.tx.select({ ...base, readers: sql<GoalReader[]>`array_remove(array[${sql.join(GOAL_READERS.map(reader => sql`case when ${flags[reader]} then ${reader} end`), sql`, `)}]::text[], null)` })
    .from(goalsGoal).where(where).orderBy(goalsGoal.createdAt, goalsGoal.id);

  const seen = rows.map((row) => {
    const { readers: held, ...rest } = row;
    return { base: rest as GoalBaseRow, readers: (held ?? []) as GoalReader[], view: viewFor({ ownerKind: row.ownerKind, visibility: row.visibility, readers: held ?? [] }) };
  }).filter(item => item.view !== 'none');

  // Person goals seen in full are read again through the access module, which has the last word.
  const fullPerson = seen.filter(item => item.base.ownerKind === 'relationship' && item.view === 'full');
  const byUse = fullPerson.filter(item => item.readers.some(reader => reader === 'owner' || reader === 'chain' || reader === 'involved' || reader === 'named_viewer'));
  const logAllClasses = options.logAllClasses ?? false;
  const definitions = await definitionsWithAccess(ctx, GOALS_USE, byUse.map(item => item.base.id), logAllClasses);
  const left = fullPerson.filter(item => !definitions.has(item.base.id) && item.readers.includes('steward'));
  for (const [id, fields] of await definitionsWithAccess(ctx, GOALS_MANAGE, left.map(item => item.base.id), logAllClasses)) definitions.set(id, fields);
  const holders = fullPerson.filter(item => !definitions.has(item.base.id) && item.readers.includes('confidential_holder'));
  for (const [id, fields] of await definitionsWithAccess(ctx, GOALS_CONFIDENTIAL, holders.map(item => item.base.id), logAllClasses)) definitions.set(id, fields);

  // Collective goals are business records; the colleague projection is the owner's choice to publish.
  const direct = seen.filter(item => item.base.ownerKind !== 'relationship'
    || (!definitions.has(item.base.id) && item.base.visibility === 'organization' && item.readers.includes('colleague')));
  if (direct.length > 0) {
    const fields = await ctx.tx.select({ id: goalsGoal.id, ...DEFINITION }).from(goalsGoal)
      .where(and(eq(goalsGoal.organizationId, ctx.organization.id), inArray(goalsGoal.id, direct.map(item => item.base.id))));
    for (const row of fields) {
      const { id, ...rest } = row;
      definitions.set(id, { ...rest, disagreementNote: null });
    }
  }

  const out: VisibleGoal[] = [];
  for (const item of seen) {
    const fields = definitions.get(item.base.id);
    if (!fields) continue;
    const view: VisibleGoal['view'] = item.base.ownerKind === 'relationship' && direct.some(other => other.base.id === item.base.id) ? 'colleague' : 'full';
    out.push({ row: { ...item.base, ...fields }, view, readers: item.readers });
  }
  return out;
}
