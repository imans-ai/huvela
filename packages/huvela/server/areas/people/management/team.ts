/**
 * What the screens of the group read, through the access module where they show a person:
 *
 * - `myTeam(ctx, {})`: "My team" as of today: the viewer's reports, read under `huvela.team.use`
 *   with the relationship as the subject (so a former report gives nothing), with who is leaving
 *   and when, who is coming (name and first day only: the incoming card is the one
 *   future-dated exception, and nothing else is read about them), and the acting periods the viewer
 *   holds or is covered by. A viewer whose Host User is linked to no Person gets `linked: false`,
 *   for an explanatory empty state.
 * - `teamMember(ctx, { relationshipId })`: the employment basics of one report.
 * - `unitManagement(ctx, { unitId, on? })`: the head, the cover, who members report to, the
 *   appointments and the members of a unit, for the panel on `org`'s unit page.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { type ProjectedRow, linkedPersonOf } from '../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { resolveStructure } from '../../org';
import { displayNames } from '../identity/persons/names';
import { readAboutRelationships, relationshipPopulation } from '../relationships/core/access';
import { relationshipsPeoplePort, statuses } from '../relationships/core/reads';
import { peopleRelationship } from '../relationships/core/schema';
import { type AppointmentView, appointmentHolds, appointmentsAbout } from './appointments';
import { notFound } from './errors';
import { type ManagerSource, headOf, resolveAtLevel, resolveForUnit } from './domain/graph';
import { managementToday } from './kinds';
import { assignmentsOn } from './placement';
import { edgesOfManagers } from './projection';
import { graphOn, unitMembers } from './resolve';

/** How far ahead "My team" looks for people coming, leaving and acting periods starting. */
const HORIZON_DAYS = 60;

export interface Named {
  readonly relationshipId: Id;
  readonly personId: Id | null;
  readonly name: string | null;
}

export interface Placement {
  readonly unit: { readonly id: Id; readonly name: string | null } | null;
  readonly job: { readonly id: Id; readonly title: string | null } | null;
}

export interface TeamReport extends Placement {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly name: string | null;
  readonly initials: string | null;
  /** How the viewer was found as the manager. */
  readonly source: ManagerSource;
  /** The first day of the current line (as far as the projection knows). */
  readonly since: LocalDate;
  /** The last day the person reports to the viewer, when it is already recorded and near. */
  readonly leavingOn: LocalDate | null;
  /** When someone covers the viewer for this report: who. */
  readonly coveredBy: Named | null;
  /** When the viewer covers someone for this report: whom. */
  readonly covering: Named | null;
  /**
   * A whole-day absence in progress today, as the absence overlay answers it for the viewer: dates
   * only, never a reason or a type. `null` when present or away for part of the day.
   */
  readonly away: TeamAway | null;
}

export interface TeamAway {
  readonly from: LocalDate;
  /** The last day, or the expected one when `untilIsEstimate`; `null` when nobody knows. */
  readonly until: LocalDate | null;
  readonly untilIsEstimate: boolean;
}

/** The viewer as the centre of "My team". */
export interface TeamViewer {
  readonly personId: Id;
  readonly name: string | null;
  readonly initials: string | null;
}

export interface IncomingReport {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly name: string | null;
  readonly startsOn: LocalDate;
}

export interface ActingPeriod {
  readonly appointmentId: Id;
  /** `holding`: the viewer is the Acting Manager; `covered`: someone covers the viewer. */
  readonly role: 'holding' | 'covered';
  readonly unit: { readonly id: Id; readonly name: string | null } | null;
  readonly covered: Named | null;
  readonly holder: Named;
  readonly from: LocalDate;
  readonly until: LocalDate | null;
  readonly current: boolean;
}

export interface MyTeamView {
  readonly on: LocalDate;
  /** Whether the viewer's Host User is linked to a Person. */
  readonly linked: boolean;
  /** The viewer's Person, at the centre of the page; `null` when not linked. */
  readonly viewer: TeamViewer | null;
  readonly reports: readonly TeamReport[];
  readonly incoming: readonly IncomingReport[];
  readonly acting: readonly ActingPeriod[];
}

async function relationshipPersons(ctx: OperationContext, ids: readonly Id[]): Promise<Map<Id, Id>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await ctx.tx.select({ id: peopleRelationship.id, personId: peopleRelationship.personId }).from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), inArray(peopleRelationship.id, unique)));
  return new Map(rows.map(row => [row.id, row.personId]));
}

/** Everyday names (and initials) of the Persons behind some relationships. */
async function namer(ctx: OperationContext, relationshipIds: readonly Id[]) {
  const persons = await relationshipPersons(ctx, relationshipIds);
  const everyday = await displayNames(ctx, { personIds: [...persons.values()], purpose: 'everyday' });
  const initials = await displayNames(ctx, { personIds: [...persons.values()], purpose: 'initials' });
  return {
    persons,
    named(relationshipId: Id | null): Named | null {
      if (!relationshipId) return null;
      const personId = persons.get(relationshipId) ?? null;
      return { relationshipId, personId, name: personId ? everyday.get(personId) ?? null : null };
    },
    name: (personId: Id | null | undefined) => (personId ? everyday.get(personId) ?? null : null),
    initials: (personId: Id | null | undefined) => (personId ? initials.get(personId) ?? null : null),
  };
}

/** Unit names and Job titles of some relationships' Assignments on a date. */
async function placementsOf(ctx: OperationContext, relationshipIds: readonly Id[], on: LocalDate): Promise<Map<Id, Placement>> {
  const assignments = await assignmentsOn(ctx, relationshipIds, on);
  const unitIds = [...new Set([...assignments.values()].flatMap(item => (item.value?.unitId ? [item.value.unitId] : [])))];
  const jobIds = [...new Set([...assignments.values()].flatMap(item => (item.value?.jobId ? [item.value.jobId] : [])))];
  const labels = unitIds.length + jobIds.length > 0 ? await resolveStructure(ctx, { on, unitIds, jobIds }) : null;
  const out = new Map<Id, Placement>();
  for (const id of relationshipIds) {
    const value = assignments.get(id)?.value ?? null;
    out.set(id, {
      unit: value?.unitId ? { id: value.unitId, name: labels?.units[value.unitId]?.label ?? null } : null,
      job: value?.jobId ? { id: value.jobId, title: labels?.jobs[value.jobId]?.label ?? null } : null,
    });
  }
  return out;
}

async function unitNames(ctx: OperationContext, unitIds: readonly Id[], on: LocalDate): Promise<Map<Id, string | null>> {
  const unique = [...new Set(unitIds)];
  if (unique.length === 0) return new Map();
  const resolved = await resolveStructure(ctx, { on, unitIds: unique });
  return new Map(unique.map(id => [id, resolved.units[id]?.label ?? null]));
}

const holdsOn = (row: { validFrom: LocalDate; validTo: LocalDate | null }, on: LocalDate) =>
  LocalDate.compare(row.validFrom, on) <= 0 && (row.validTo === null || LocalDate.compare(on, row.validTo) < 0);

const EMPTY_TEAM = (on: LocalDate, viewer: TeamViewer | null): MyTeamView => ({ on, linked: viewer !== null, viewer, reports: [], incoming: [], acting: [] });

async function viewerOf(ctx: OperationContext, personId: Id): Promise<TeamViewer> {
  const everyday = await displayNames(ctx, { personIds: [personId], purpose: 'everyday' });
  const initials = await displayNames(ctx, { personIds: [personId], purpose: 'initials' });
  return { personId, name: everyday.get(personId) ?? null, initials: initials.get(personId) ?? null };
}

/** Today's status of some reports, as it answers the viewer: a whole-day absence (dates only) and a last day ahead. */
async function statusToday(ctx: OperationContext, relationshipIds: readonly Id[], today: LocalDate): Promise<Map<Id, { away: TeamAway | null; lastDay: LocalDate | null }>> {
  const out = new Map<Id, { away: TeamAway | null; lastDay: LocalDate | null }>();
  if (relationshipIds.length === 0) return out;
  for (const [id, status] of await statuses(ctx, { relationshipIds, date: today })) {
    const away = status.away?.coverage === 'full_day' ? { from: status.away.from, until: status.away.to, untilIsEstimate: status.away.toIsEstimate } : null;
    out.set(id, { away, lastDay: status.state === 'active' ? status.to : null });
  }
  return out;
}

/** The edges that make someone the viewer's report today (never one of the viewer's own relationships). */
const currentEdges = <T extends { validFrom: LocalDate; validTo: LocalDate | null; reportRelationshipId: Id; managerRelationshipId: Id | null }>(rows: readonly T[], today: LocalDate, mine: ReadonlySet<Id>): T[] =>
  rows.filter(row => holdsOn(row, today) && row.reportRelationshipId !== row.managerRelationshipId && !mine.has(row.reportRelationshipId));

/** The reports among `ids` the viewer may read today, through the access module. */
async function readableReports(ctx: OperationContext, ids: readonly Id[]): Promise<ProjectedRow<{ id: Id; personId: Id }>[]> {
  if (ids.length === 0) return [];
  return readAboutRelationships<{ id: Id; personId: Id }>(ctx, {
    capability: 'huvela.team.use',
    tables: peopleRelationship,
    describe: { list: 'my_team' },
    query: ({ where, select }) => ctx.tx.select({ id: peopleRelationship.id, personId: peopleRelationship.personId, ...select }).from(peopleRelationship)
      .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), inArray(peopleRelationship.id, [...ids]), where)) as unknown as Promise<{ id: Id; personId: Id }[]>,
  });
}

/**
 * The reports "My team" lists today, as relationship ids (what the team summary counts over):
 * `null` when the viewer's Host User is linked to no Person.
 */
export async function currentReportIds(ctx: OperationContext, today: LocalDate): Promise<readonly Id[] | null> {
  const personId = await linkedPersonOf(ctx);
  if (!personId) return null;
  const mine = (await relationshipsPeoplePort.relationshipsOf(ctx, { personId, on: today })).map(item => item.relationshipId);
  if (mine.length === 0) return [];
  const rows = await edgesOfManagers(ctx, mine, { from: today, to: LocalDate.addDays(today, 1) });
  const ids = [...new Set(currentEdges(rows, today, new Set(mine)).map(row => row.reportRelationshipId))];
  return (await readableReports(ctx, ids)).map(row => row.id);
}

/** "My team" as of today. */
export const myTeam = defineQuery('people.myTeam', async (ctx, _input: Record<string, never>): Promise<MyTeamView> => {
  const today = managementToday(ctx);
  const personId = await linkedPersonOf(ctx);
  if (!personId) return EMPTY_TEAM(today, null);
  const viewer = await viewerOf(ctx, personId);
  const mine = (await relationshipsPeoplePort.relationshipsOf(ctx, { personId, on: today })).map(item => item.relationshipId);
  if (mine.length === 0) return EMPTY_TEAM(today, viewer);
  const horizon = LocalDate.addDays(today, HORIZON_DAYS);
  const mineSet = new Set(mine);
  const rows = await edgesOfManagers(ctx, mine, { from: today, to: horizon });
  const current = currentEdges(rows, today, mineSet);
  const currentIds = [...new Set(current.map(row => row.reportRelationshipId))];

  // The reports the viewer may read today, through the access module.
  const visible = await readableReports(ctx, currentIds);
  const visibleIds = visible.map(row => row.id);

  const incomingRows = rows.filter(row => LocalDate.compare(row.validFrom, today) > 0
    && row.managerRelationshipId !== null
    && mineSet.has(row.managerRelationshipId)
    && !currentIds.includes(row.reportRelationshipId));
  const appointments = await appointmentsAbout(ctx, { appointeeIds: mine, coveredRelationshipIds: mine });
  const headed = appointments.filter(item => item.role === 'head' && mineSet.has(item.relationshipId) && item.unitId !== null);
  const unitCover = headed.length > 0 ? await appointmentsAbout(ctx, { unitIds: headed.map(item => item.unitId!) }) : [];
  const actingRows = [...appointments, ...unitCover.filter(item => item.role === 'acting')]
    .filter((item, index, all) => item.role === 'acting' && all.findIndex(other => other.id === item.id) === index)
    .filter(item => item.until === null || LocalDate.compare(item.until, today) >= 0)
    .filter(item => LocalDate.compare(item.from, horizon) <= 0);

  const names = await namer(ctx, [
    ...visibleIds,
    ...incomingRows.map(row => row.reportRelationshipId),
    ...current.flatMap(row => [row.managerRelationshipId, row.substantiveRelationshipId].filter((id): id is Id => id !== null)),
    ...actingRows.flatMap(item => [item.relationshipId, ...(item.coveredRelationshipId ? [item.coveredRelationshipId] : [])]),
  ]);
  const placements = await placementsOf(ctx, visibleIds, today);
  const statusOf = await statusToday(ctx, visibleIds, today);
  const actingUnits = await unitNames(ctx, actingRows.flatMap(item => (item.unitId ? [item.unitId] : [])), today);

  const reports: TeamReport[] = visible.map((row) => {
    const edge = current.find(item => item.reportRelationshipId === row.id)!;
    // Follow the line forward while the viewer still manages the report, or is covered for it.
    let last: typeof edge = edge;
    for (let guard = 0; last.validTo !== null && guard < rows.length; guard++) {
      const end = last.validTo;
      const next = rows.find(item => item.reportRelationshipId === row.id && item.validFrom === end);
      const stillMine = next && [next.managerRelationshipId, next.substantiveRelationshipId].some(id => id !== null && mineSet.has(id));
      if (!next || !stillMine) break;
      last = next;
    }
    const lineEnds = last.validTo !== null && LocalDate.compare(last.validTo, horizon) <= 0 ? LocalDate.addDays(last.validTo, -1) : null;
    // The relationship's own last day, when it is recorded and within the horizon.
    const status = statusOf.get(row.id);
    const lastDay = status?.lastDay && LocalDate.compare(status.lastDay, horizon) <= 0 ? status.lastDay : null;
    const leavingOn = lineEnds && lastDay ? LocalDate.min(lineEnds, lastDay) : lineEnds ?? lastDay;
    const viewerActs = edge.source === 'acting' && edge.managerRelationshipId !== null && mineSet.has(edge.managerRelationshipId);
    const someoneCovers = edge.source === 'acting' && !viewerActs;
    const personOf = names.persons.get(row.id) ?? (row.personId as Id);
    return {
      relationshipId: row.id,
      personId: personOf,
      name: names.name(personOf),
      initials: names.initials(personOf),
      source: edge.source,
      since: edge.validFrom,
      leavingOn,
      coveredBy: someoneCovers ? names.named(edge.managerRelationshipId) : null,
      covering: viewerActs ? names.named(edge.substantiveRelationshipId) : null,
      away: status?.away ?? null,
      ...(placements.get(row.id) ?? { unit: null, job: null }),
    };
  }).sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''));

  // Each incoming person once, on the first day they report to the viewer.
  const firstRows = [...incomingRows].sort((a, b) => LocalDate.compare(b.validFrom, a.validFrom));
  const incoming: IncomingReport[] = [...new Map(firstRows.map(row => [row.reportRelationshipId, row])).values()].flatMap((row) => {
    const reportPerson = names.persons.get(row.reportRelationshipId);
    return reportPerson ? [{ relationshipId: row.reportRelationshipId, personId: reportPerson, name: names.name(reportPerson), startsOn: row.validFrom }] : [];
  }).sort((a, b) => LocalDate.compare(a.startsOn, b.startsOn));

  const acting: ActingPeriod[] = actingRows.map(item => ({
    appointmentId: item.id,
    role: mineSet.has(item.relationshipId) ? 'holding' : 'covered',
    unit: item.unitId ? { id: item.unitId, name: actingUnits.get(item.unitId) ?? null } : null,
    covered: names.named(item.coveredRelationshipId),
    holder: names.named(item.relationshipId)!,
    from: item.from,
    until: item.until,
    current: appointmentHolds(item, today),
  }));

  return { on: today, linked: true, viewer, reports, incoming, acting };
});

export interface TeamMemberView extends Placement {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly name: string | null;
  readonly initials: string | null;
  readonly legalEntity: { readonly id: Id; readonly name: string } | null;
  readonly start: LocalDate | null;
  readonly end: LocalDate | null;
  readonly state: string | null;
  readonly manager: { readonly current: Named | null; readonly source: ManagerSource; readonly substantive: Named | null };
  readonly workEmail: string | null;
  readonly workPhone: string | null;
  /** Fields the viewer may not read. */
  readonly hidden: readonly string[];
}

interface MemberRow {
  readonly id: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly startDate: LocalDate;
  readonly endDate: LocalDate | null;
  readonly workEmail: string | null;
  readonly workPhone: string | null;
}

/** The employment basics of one report the viewer may read today (`no_access` otherwise). */
export const teamMember = defineQuery('people.teamMember', async (ctx, input: { relationshipId: Id }): Promise<TeamMemberView> => {
  const today = managementToday(ctx);
  const [row] = await readAboutRelationships<MemberRow>(ctx, {
    capability: 'huvela.team.use',
    tables: peopleRelationship,
    describe: { employmentRelationshipId: input.relationshipId },
    query: ({ where, select }) => ctx.tx.select({
      id: peopleRelationship.id,
      personId: peopleRelationship.personId,
      legalEntityId: peopleRelationship.legalEntityId,
      startDate: peopleRelationship.startDate,
      endDate: peopleRelationship.endDate,
      workEmail: peopleRelationship.workEmail,
      workPhone: peopleRelationship.workPhone,
      ...select,
    }).from(peopleRelationship)
      .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.id, input.relationshipId), where)) as unknown as Promise<MemberRow[]>,
  });
  // Not a report of the viewer today (or not a relationship at all): the same answer either way.
  if (!row) throw notFound('employment_relationship');
  const graph = await graphOn(ctx, today);
  const manager = resolveAtLevel(graph, row.id, 1);
  const names = await namer(ctx, [row.id, ...(manager.relationshipId ? [manager.relationshipId] : []), ...(manager.substantiveRelationshipId ? [manager.substantiveRelationshipId] : [])]);
  const personId = names.persons.get(row.id) ?? (row.personId as Id);
  const legalEntity = row.legalEntityId ? await getLegalEntity(ctx, { id: row.legalEntityId }) : null;
  const status = row.startDate ? (await statuses(ctx, { relationshipIds: [row.id], date: today })).get(row.id) ?? null : null;
  const placement = row.startDate ? (await placementsOf(ctx, [row.id], today)).get(row.id) : undefined;
  return {
    relationshipId: row.id,
    personId,
    name: names.name(personId),
    initials: names.initials(personId),
    legalEntity: legalEntity ? { id: legalEntity.id, name: legalEntity.displayName } : null,
    start: row.startDate ?? null,
    end: row.endDate ?? null,
    state: status?.state ?? null,
    manager: { current: names.named(manager.relationshipId), source: manager.source, substantive: names.named(manager.substantiveRelationshipId) },
    workEmail: row.workEmail ?? null,
    workPhone: row.workPhone ?? null,
    hidden: row.accessHidden,
    ...(placement ?? { unit: null, job: null }),
  };
});

export interface UnitAppointment extends AppointmentView {
  readonly holder: Named;
  readonly coveredPerson: Named | null;
  readonly current: boolean;
}

export interface UnitManagementView {
  readonly unitId: Id;
  readonly on: LocalDate;
  readonly head: Named | null;
  readonly acting: Named | null;
  /** Who an ordinary member of the unit reports to on the date, and how. */
  readonly membersReportTo: { readonly manager: Named | null; readonly source: ManagerSource };
  readonly appointments: readonly UnitAppointment[];
  /** The relationships assigned directly to the unit that the viewer may see; `null` without `huvela.people.view`. */
  readonly members: readonly Named[] | null;
  readonly memberCount: number;
  readonly canManage: boolean;
}

/** The unit page's management panel: head, cover, who members report to, appointments and members. */
export const unitManagement = defineQuery('people.unitManagement', async (ctx, input: { unitId: Id; on?: LocalDate | null }): Promise<UnitManagementView> => {
  const on = input.on ? LocalDate.parse(input.on) : managementToday(ctx);
  const graph = await graphOn(ctx, on);
  const headId = headOf(graph, input.unitId);
  const appointments = await appointmentsAbout(ctx, { unitIds: [input.unitId] });
  const actingNow = appointments.find(item => item.role === 'acting' && appointmentHolds(item, on)) ?? null;
  const reportTo = resolveForUnit(graph, input.unitId);
  const memberIds = await unitMembers(ctx, { unitIds: [input.unitId], on, direct: true });
  let visibleMembers: Id[] | null = null;
  if (ctx.can('huvela.people.view') && memberIds.length > 0) {
    const reached = await relationshipPopulation(ctx, 'huvela.people.view');
    const seen = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship)
      .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), inArray(peopleRelationship.id, memberIds), reached));
    visibleMembers = seen.map(row => row.id);
  }
  else if (ctx.can('huvela.people.view')) visibleMembers = [];
  const names = await namer(ctx, [
    ...(headId ? [headId] : []),
    ...(reportTo.relationshipId ? [reportTo.relationshipId] : []),
    ...appointments.flatMap(item => [item.relationshipId, ...(item.coveredRelationshipId ? [item.coveredRelationshipId] : [])]),
    ...(visibleMembers ?? []),
  ]);
  return {
    unitId: input.unitId,
    on,
    head: names.named(headId),
    acting: actingNow ? names.named(actingNow.relationshipId) : null,
    membersReportTo: { manager: names.named(reportTo.relationshipId), source: reportTo.source },
    appointments: appointments.map(item => ({
      ...item,
      holder: names.named(item.relationshipId)!,
      coveredPerson: names.named(item.coveredRelationshipId),
      current: appointmentHolds(item, on),
    })).reverse(),
    members: visibleMembers ? visibleMembers.map(id => names.named(id)!).sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '')) : null,
    memberCount: memberIds.length,
    canManage: ctx.can('huvela.people.manage'),
  };
});
