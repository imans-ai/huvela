/**
 * What others ask about Positions without reading their tables:
 *
 * - `listPositions`, `positionChoices` and `vacantPositions`: the Positions page, the Position picker
 *   and the vacancies the org chart shows. A vacant Position is shown only to HR (the Structure
 *   pages' or the people area's Permission) and to managers (someone who manages a relationship
 *   today); everyone else sees only Positions somebody holds.
 * - `checkPositionHold`: whether a relationship may hold a Position over an interval, and the unit
 *   and Job its Assignment must then carry. The people area calls it from the Assignment fact group:
 *   with position management on, an Assignment must reference a Position open for it (or `frozen`
 *   when it already held it), of its Legal Entity, whose capacity its full-time equivalent still
 *   fits; with it off, it must reference none.
 * - `positionUsage`: the `org.usage` answer for Positions: a unit or a Job that a Position not
 *   closed still points at cannot be closed or deactivated.
 */
import { and, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { accessContext } from '../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { getEstablishment } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { structureToday } from '../structure/kinds';
import type { UsageAnswer } from '../structure/ports';
import { acceptsHolder, holdingExcess, mismatchedFields } from './domain/capacity';
import { POSITIONS_KEY } from './kinds';
import { type PositionView, holdingsOf, positionManagementOn, positionTimeline, positionsOn } from './positions';
import { orgPositionVersion } from './schema';

/**
 * Whether the viewer may see vacant Positions: HR (`huvela.org.view` or `huvela.people.manage`) or a
 * manager (one of their relationships has a direct report today).
 */
export async function canSeeVacancies(ctx: OperationContext): Promise<boolean> {
  if (ctx.can('huvela.org.view') || ctx.can('huvela.people.manage')) return true;
  const access = await accessContext(ctx);
  if (access.relationshipIds.length === 0) return false;
  try {
    for (const relationshipId of access.relationshipIds) {
      const reports = await people(ctx).reports(ctx, { managerRelationshipId: relationshipId, on: access.today, depth: 1 });
      if (reports.length > 0) return true;
    }
  }
  catch {
    return false;
  }
  return false;
}

export interface PositionList {
  readonly on: LocalDate;
  /** Whether position management is on; while it is off the list is empty and the page explains why. */
  readonly enabled: boolean;
  readonly positions: readonly PositionView[];
}

/**
 * The Positions page: every Position on a date (today by default) with its derived occupancy, by
 * number; closed ones only with `includeClosed`; optionally of one unit (and the units below it are
 * not included) or of one occupancy.
 */
export const listPositions = defineQuery('org.positions', async (ctx, input: {
  on?: LocalDate | null;
  unitId?: Id | null;
  occupancy?: 'vacant' | 'partly_filled' | 'filled' | null;
  includeClosed?: boolean;
}): Promise<PositionList> => {
  const on = input.on ?? structureToday(ctx);
  if (!(await positionManagementOn(ctx))) return { on, enabled: false, positions: [] };
  const vacancies = await canSeeVacancies(ctx);
  const positions = (await positionsOn(ctx, { on, unitIds: input.unitId ? [input.unitId] : null, includeClosed: input.includeClosed ?? false }))
    .filter(view => vacancies || view.occupancy !== 'vacant')
    .filter(view => !input.occupancy || view.occupancy === input.occupancy);
  return { on, enabled: true, positions };
});

export interface PositionChoice {
  readonly id: Id;
  readonly number: string;
  readonly title: string;
  readonly unitId: Id;
  readonly unitName: string | null;
  readonly jobId: Id;
  readonly jobTitle: string | null;
  readonly establishmentId: Id;
  readonly establishmentName: string | null;
  readonly state: PositionView['state'];
  /** Full-time equivalents still free on the date. */
  readonly free: string;
}

export interface PositionChoices {
  readonly on: LocalDate;
  readonly enabled: boolean;
  readonly positions: readonly PositionChoice[];
}

const choiceOf = (view: PositionView): PositionChoice => ({
  id: view.id,
  number: view.number,
  title: view.title,
  unitId: view.unitId,
  unitName: view.unitName,
  jobId: view.jobId,
  jobTitle: view.jobTitle,
  establishmentId: view.establishmentId,
  establishmentName: view.establishmentName,
  state: view.state,
  free: view.free,
});

/**
 * What the Position picker offers on a date (today by default) for a relationship of a Legal
 * Entity: the `open` Positions of that entity with capacity left, plus `includeId` (the one the
 * Assignment already references) whatever its state. Empty while position management is off or for
 * a viewer who may not see vacancies.
 */
export const positionChoices = defineQuery('org.positionChoices', async (ctx, input: { on?: LocalDate | null; legalEntityId?: Id | null; includeId?: Id | null }): Promise<PositionChoices> => {
  const on = input.on ?? structureToday(ctx);
  if (!(await positionManagementOn(ctx))) return { on, enabled: false, positions: [] };
  if (!(await canSeeVacancies(ctx))) return { on, enabled: true, positions: [] };
  const views = await positionsOn(ctx, { on, legalEntityId: input.legalEntityId ?? null });
  const offered = views.filter(view => view.id === input.includeId || (view.state === 'open' && view.occupancy !== 'filled'));
  return { on, enabled: true, positions: offered.map(choiceOf) };
});

/**
 * The vacant Positions on a date (today by default), optionally of some units, for the org chart:
 * Positions open with capacity left. Empty while position management is off or for a viewer who is
 * neither HR nor a manager.
 */
export const vacantPositions = defineQuery('org.vacantPositions', async (ctx, input: { on?: LocalDate | null; unitIds?: readonly Id[] | null }): Promise<readonly PositionChoice[]> => {
  const on = input.on ?? structureToday(ctx);
  if (!(await positionManagementOn(ctx)) || !(await canSeeVacancies(ctx))) return [];
  const views = await positionsOn(ctx, { on, unitIds: input.unitIds ?? null });
  return views.filter(view => view.state === 'open' && view.occupancy !== 'filled').map(choiceOf);
});

// ---------------------------------------------------------------------------------------------
// Holding a Position

/** One reason an Assignment may not reference a Position: the rule, the field and the copy parameters. */
export interface HoldIssue {
  readonly rule: string;
  readonly field: 'positionId' | 'unitId' | 'jobId';
  /** The copy key, in `org-positions`. */
  readonly labelKey: string;
  readonly params?: Readonly<Record<string, string>>;
}

export interface HoldCheck {
  /** Whether position management is on on the date asked: an Assignment must then reference a Position. */
  readonly required: boolean;
  /** The Position's unit, Job and Establishment on `from`, which the Assignment mirrors. */
  readonly position: { readonly id: Id; readonly unitId: Id; readonly jobId: Id; readonly establishmentId: Id } | null;
  readonly issues: readonly HoldIssue[];
}

const holdIssue = (rule: string, field: HoldIssue['field'], params?: Readonly<Record<string, string>>): HoldIssue =>
  ({ rule, field, labelKey: `${POSITIONS_KEY}.errors.${rule}`, ...(params ? { params } : {}) });

/**
 * Whether the relationship may hold `positionId` over `[from, until)` with its full-time
 * equivalent, and what the Assignment must carry. `unitId` and `jobId` are what the Assignment
 * proposes, if anything: each must equal the Position's. Never throws for a rule; returns issues.
 */
export const checkPositionHold = defineQuery('org.checkPositionHold', async (ctx, input: {
  relationshipId: Id;
  legalEntityId: Id;
  positionId: Id | null;
  from: LocalDate;
  until: LocalDate | null;
  fte: string;
  unitId?: Id | null;
  jobId?: Id | null;
}): Promise<HoldCheck> => {
  const required = await positionManagementOn(ctx);
  if (!required) return { required, position: null, issues: input.positionId ? [holdIssue('positions_off', 'positionId')] : [] };
  if (!input.positionId) return { required, position: null, issues: [holdIssue('position_required', 'positionId')] };
  const reading = await positionTimeline.at(ctx, { subjectId: input.positionId, date: input.from });
  if (reading.state !== 'known') return { required, position: null, issues: [holdIssue('position_unknown', 'positionId')] };
  const value = reading.value;
  const position = { id: input.positionId, unitId: value.unitId, jobId: value.jobId, establishmentId: value.establishmentId };
  const issues: HoldIssue[] = [];
  const holdings = (await holdingsOf(ctx, [input.positionId], LocalDate.addDays(input.from, -1), input.until)).get(input.positionId) ?? [];
  const yesterday = LocalDate.addDays(input.from, -1);
  const alreadyHolding = holdings.some(holding => holding.relationshipId === input.relationshipId && holding.from <= yesterday && (holding.until === null || holding.until > yesterday));
  if (!acceptsHolder(value.state, alreadyHolding)) issues.push(holdIssue('position_not_open', 'positionId', { state: value.state }));
  const establishment = await getEstablishment(ctx, { id: value.establishmentId, on: input.from }).catch(() => null);
  if (!establishment || establishment.legalEntityId !== input.legalEntityId) issues.push(holdIssue('position_of_another_legal_entity', 'positionId'));
  for (const field of mismatchedFields({ unitId: input.unitId ?? null, jobId: input.jobId ?? null }, value)) issues.push(holdIssue('position_mismatch', field));
  const excess = holdingExcess({
    holdings: holdings.filter(holding => holding.until === null || holding.until > input.from),
    proposed: { relationshipId: input.relationshipId, from: input.from, until: input.until, fte: input.fte },
    capacity: value.capacity,
    overlapUntil: value.overlapUntil,
  });
  if (excess) issues.push(holdIssue('position_over_capacity', 'positionId', { on: excess.on, used: excess.used, limit: excess.limit }));
  return { required, position, issues };
});

// ---------------------------------------------------------------------------------------------
// org.usage

/** The Positions not closed that point at units or Jobs on or after a date. Registered from the group's composition file. */
export const positionUsage: UsageAnswer = async (ctx, { subject, ids, after }) => {
  if (ids.length === 0 || (subject !== 'unit' && subject !== 'job')) return [];
  const column = subject === 'unit' ? orgPositionVersion.unitId : orgPositionVersion.jobId;
  const rows = await ctx.tx.select({ positionId: orgPositionVersion.subjectId, target: column }).from(orgPositionVersion)
    .where(and(
      eq(orgPositionVersion.organizationId, ctx.organization.id),
      isNull(orgPositionVersion.supersededAt),
      ne(orgPositionVersion.state, 'closed'),
      or(isNull(orgPositionVersion.validTo), sql`${orgPositionVersion.validTo} > ${after}`),
      inArray(column, [...ids]),
    ));
  const counted = new Map<Id, Set<Id>>();
  for (const row of rows) counted.set(row.target, (counted.get(row.target) ?? new Set()).add(row.positionId));
  return [...counted].map(([id, positions]) => ({ id, labelKey: `${POSITIONS_KEY}.usage.positions`, count: positions.size }));
};
