/**
 * Reads of rosters: the planner's list and grid, the history of Roster Versions, and the worker's
 * own plan with their Crew's published roster.
 *
 * - `rosters` and `roster` go through the access kernel under `huvela.rosters.plan`: a manager sees
 *   the rows of current reports, a specialist the rows a Grant covers; members out of reach are
 *   counted, never shown. A roster none of whose members the viewer reaches is left out of the list
 *   (unless it has no member yet).
 * - `rosterVersions`: the versions of a roster with who published them, their findings and their
 *   changes, about the members the viewer reaches.
 * - `myRoster` (`huvela.self.use`): the worker's Expected Days of a range, with what came from a
 *   published roster and what changed late, and, when the Crew's setting allows it, the Crew's
 *   published roster: names, shift codes and "unavailable" without a reason. Nothing else about a
 *   colleague.
 */
import { and, asc, desc, eq, gt, gte, inArray, isNull, lte, or } from 'drizzle-orm';
import type { DataClass } from '../../../db/schema/columns';
import { accessContext } from '../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { getEstablishment } from '../../../kernel/structure';
import { type Instant, LocalDate } from '../../../kernel/time';
import { readAboutRelationships } from '../arrangements/access';
import type { ExpectedDay } from '../arrangements/domain/expected';
import { type ShiftTemplateContent, wallSeconds } from '../arrangements/domain/schedules';
import { loadExpectedDays } from '../arrangements/expected';
import { worktimeToday } from '../arrangements/kinds';
import { registeredAbsenceSource } from '../arrangements/ports';
import { worktimeArrangement, worktimeShiftTemplate, worktimeShiftTemplateVersion } from '../arrangements/schema';
import type { PlannedKind, RosterFinding } from './domain/checks';
import { type AdHocSegmentInput, findRoster } from './drafts';
import { PLAN_CAPABILITY, PUBLISH_CAPABILITY, refuse } from './kinds';
import { type Member, covers, crewsOf, membersOf, paletteOf } from './members';
import { entriesOf } from './publish';
import { plannedInForce } from './source';
import { type RosterChange, worktimeRoster, worktimeRosterVersion } from './schema';

/** One cell of the grid: what is planned for a member on a date. */
export interface RosterCell {
  readonly date: LocalDate;
  readonly kind: PlannedKind;
  /** The painted template (the draft) or the template the version pinned, when known. */
  readonly templateId: Id | null;
  readonly code: string | null;
  readonly label: string | null;
  /** Wall-clock seconds from the start of the date: the shift's first and last segment. */
  readonly startSecond: number | null;
  readonly endSecond: number | null;
  /** A draft shift without a template: its ad-hoc segments in the shape `saveRoster` takes back. */
  readonly segments: readonly AdHocSegmentInput[] | null;
}

export interface RosterMemberRow {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly name: string | null;
  readonly crewIds: readonly Id[];
  /** The dates of the range the relationship is in one of the roster's Crews. */
  readonly memberDates: readonly LocalDate[];
  readonly draft: readonly RosterCell[];
  readonly published: readonly RosterCell[];
}

export interface RosterTemplate {
  readonly id: Id;
  readonly code: string;
  readonly name: string;
  readonly startSecond: number;
  readonly endSecond: number;
  readonly contractualSeconds: number;
}

export interface RosterVersionSummary {
  readonly id: Id;
  readonly number: number;
  readonly publishedAt: Instant;
  readonly publishedBy: string;
  readonly changes: readonly RosterChange[];
  readonly findings: readonly RosterFinding[];
  readonly overrideReason: string | null;
}

export interface RosterView {
  readonly id: Id;
  readonly name: string;
  readonly establishmentId: Id;
  readonly establishmentName: string | null;
  readonly crews: readonly { readonly id: Id; readonly code: string; readonly name: string }[];
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly version: number;
  readonly current: { readonly id: Id; readonly number: number; readonly publishedAt: Instant } | null;
  /** Whether the draft differs from the version in force (or nothing is published yet). */
  readonly unpublished: boolean;
  readonly days: readonly LocalDate[];
  readonly templates: readonly RosterTemplate[];
  readonly rows: readonly RosterMemberRow[];
  /** Members of the Crews the viewer does not reach: counted, never shown. */
  readonly hiddenMembers: number;
  readonly canPublish: boolean;
}

export interface RosterSummary {
  readonly id: Id;
  readonly name: string;
  readonly establishmentId: Id;
  readonly crews: readonly { readonly id: Id; readonly name: string }[];
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly currentNumber: number | null;
  readonly publishedAt: Instant | null;
  readonly unpublished: boolean;
  readonly members: number;
}

const datesOf = (from: LocalDate, to: LocalDate) => Array.from({ length: LocalDate.daysBetween(from, to) + 1 }, (_, index) => LocalDate.addDays(from, index));

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/** Template ids and codes by version id, for cells read from a version. */
async function templatesOfVersions(ctx: OperationContext, versionIds: readonly Id[]): Promise<Map<Id, { id: Id; code: string }>> {
  if (versionIds.length === 0) return new Map();
  const rows = await ctx.tx.select({ versionId: worktimeShiftTemplateVersion.id, id: worktimeShiftTemplate.id, code: worktimeShiftTemplate.code })
    .from(worktimeShiftTemplateVersion)
    .innerJoin(worktimeShiftTemplate, and(eq(worktimeShiftTemplate.organizationId, worktimeShiftTemplateVersion.organizationId), eq(worktimeShiftTemplate.id, worktimeShiftTemplateVersion.templateId)))
    .where(and(eq(worktimeShiftTemplateVersion.organizationId, ctx.organization.id), inArray(worktimeShiftTemplateVersion.id, [...new Set(versionIds)])));
  return new Map(rows.map(row => [row.versionId, { id: row.id, code: row.code }]));
}

/** Ad-hoc content as the segments `saveRoster` takes; a break without a window is left out. */
function adHocSegments(content: ShiftTemplateContent | null): AdHocSegmentInput[] | null {
  if (!content) return null;
  return content.segments.flatMap((segment): AdHocSegmentInput[] => {
    if (segment.from === null || segment.to === null) return [];
    const base = { kind: segment.kind, from: segment.from.time, fromNextDay: segment.from.day === 1, to: segment.to.time, toNextDay: segment.to.day === 1 };
    return [segment.kind === 'standby' ? { ...base, location: segment.location } : base];
  });
}

function spanSeconds(content: ShiftTemplateContent | null): { startSecond: number | null; endSecond: number | null } {
  const values = (content?.segments ?? []).flatMap(segment => (segment.from !== null && segment.to !== null ? [wallSeconds(segment.from), wallSeconds(segment.to)] : []));
  return values.length === 0 ? { startSecond: null, endSecond: null } : { startSecond: Math.min(...values), endSecond: Math.max(...values) };
}

/** The members the viewer may plan for, with whatever `load` returns about them. */
async function reachable<F extends Record<string, unknown>>(ctx: OperationContext, members: readonly Member[], fields: { readonly [K in keyof F]: readonly DataClass[] }, load: (ids: readonly Id[]) => Promise<ReadonlyMap<Id, F>>) {
  return readAboutRelationships<F>(ctx, {
    capability: PLAN_CAPABILITY,
    subjects: members.map(member => ({ id: member.relationshipId, personId: member.personId, legalEntityId: member.legalEntityId })),
    fields,
    load,
  });
}

/** A roster's grid: its draft and its version in force for each member the viewer may plan. */
export const roster = defineQuery('worktime.roster', async (ctx, input: { rosterId: Id }): Promise<RosterView> => {
  const row = await findRoster(ctx, input.rosterId);
  const crews = await crewsOf(ctx, row.crewIds);
  const members = await membersOf(ctx, row.crewIds, row.dateFrom, row.dateTo);
  const published = row.currentVersionId ? await entriesOf(ctx, row.currentVersionId) : [];
  const versionTemplates = await templatesOfVersions(ctx, published.flatMap(entry => (entry.templateVersionId ? [entry.templateVersionId] : [])));
  const palette = await paletteOf(ctx);
  const painted = await paletteOf(ctx, [...new Set(row.draft.flatMap(shift => (shift.templateId ? [shift.templateId] : [])))]);
  const byTemplate = new Map([...palette, ...painted].map(item => [item.id, item]));
  const [current] = row.currentVersionId
    ? await ctx.tx.select({ id: worktimeRosterVersion.id, number: worktimeRosterVersion.number, publishedAt: worktimeRosterVersion.publishedAt }).from(worktimeRosterVersion)
        .where(and(eq(worktimeRosterVersion.organizationId, ctx.organization.id), eq(worktimeRosterVersion.id, row.currentVersionId)))
    : [];
  const days = datesOf(row.dateFrom, row.dateTo);
  const read = await reachable<{ draft: RosterCell[]; published: RosterCell[] }>(ctx, members, { draft: ['time'], published: ['time'] }, async (ids) => {
    const out = new Map<Id, { draft: RosterCell[]; published: RosterCell[] }>();
    for (const id of ids) {
      const draft = row.draft.filter(shift => shift.relationshipId === id).map((shift): RosterCell => {
        const template = shift.templateId ? byTemplate.get(shift.templateId) ?? null : null;
        const span = template ? { startSecond: template.startSecond, endSecond: template.endSecond } : spanSeconds(shift.content);
        return { date: shift.date, kind: shift.kind, templateId: shift.templateId, code: template?.code ?? null, label: shift.label, ...span, segments: shift.templateId ? null : adHocSegments(shift.content) };
      });
      const inForce = published.filter(entry => entry.relationshipId === id).map((entry): RosterCell => {
        const template = entry.templateVersionId ? versionTemplates.get(entry.templateVersionId) ?? null : null;
        return { date: entry.date, kind: entry.kind, templateId: template?.id ?? null, code: template?.code ?? null, label: entry.label, ...spanSeconds(entry.content), segments: null };
      });
      out.set(id, { draft, published: inForce });
    }
    return out;
  });
  const shown = members.filter(member => read.has(member.relationshipId));
  const names = await people(ctx).displayNames(ctx, { personIds: shown.map(member => member.personId), purpose: 'everyday' });
  const rows: RosterMemberRow[] = shown.map((member) => {
    const value = read.get(member.relationshipId)!;
    return {
      relationshipId: member.relationshipId,
      personId: member.personId,
      name: names.get(member.personId) ?? null,
      crewIds: member.crewIds,
      memberDates: days.filter(date => member.memberships.some(item => covers(item, date))),
      draft: value.draft ?? [],
      published: value.published ?? [],
    };
  }).sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''));
  const establishment = await getEstablishment(ctx, { id: row.establishmentId }).catch(() => null);
  const unpublished = row.currentVersionId === null
    || canonical(row.draft.map(shift => [shift.relationshipId, shift.date, shift.kind, shift.label]).sort())
    !== canonical(published.map(entry => [entry.relationshipId, entry.date, entry.kind, entry.label]).sort())
    || row.draft.some((shift) => {
      const entry = published.find(item => item.relationshipId === shift.relationshipId && item.date === shift.date);
      const template = shift.templateId ? byTemplate.get(shift.templateId) ?? null : null;
      return !entry || (template ? template.versionId !== entry.templateVersionId : canonical(shift.content) !== canonical(entry.content));
    });
  return {
    id: row.id,
    name: row.name,
    establishmentId: row.establishmentId,
    establishmentName: establishment?.attributes?.name ?? null,
    crews: crews.map(crew => ({ id: crew.id, code: crew.code, name: crew.name })),
    from: row.dateFrom,
    to: row.dateTo,
    version: row.version,
    current: current ?? null,
    unpublished,
    days,
    templates: palette.map(item => ({ id: item.id, code: item.code, name: item.name, startSecond: item.startSecond, endSecond: item.endSecond, contractualSeconds: item.contractualSeconds })),
    rows,
    hiddenMembers: members.length - shown.length,
    canPublish: ctx.can(PUBLISH_CAPABILITY),
  };
});

/** The rosters the viewer plans, newest range first; `establishmentId` narrows the list. */
export const rosters = defineQuery('worktime.rosters', async (ctx, input: { establishmentId?: Id | null }): Promise<readonly RosterSummary[]> => {
  const rows = await ctx.tx.select().from(worktimeRoster).where(and(
    eq(worktimeRoster.organizationId, ctx.organization.id),
    ...(input.establishmentId ? [eq(worktimeRoster.establishmentId, input.establishmentId)] : []),
  )).orderBy(desc(worktimeRoster.dateFrom), asc(worktimeRoster.name)).limit(200);
  const crewNames = new Map((await crewsOf(ctx, [...new Set(rows.flatMap(row => row.crewIds))])).map(crew => [crew.id, crew.name]));
  const versions = new Map((rows.some(row => row.currentVersionId)
    ? await ctx.tx.select({ id: worktimeRosterVersion.id, number: worktimeRosterVersion.number, publishedAt: worktimeRosterVersion.publishedAt }).from(worktimeRosterVersion)
        .where(and(eq(worktimeRosterVersion.organizationId, ctx.organization.id), inArray(worktimeRosterVersion.id, rows.flatMap(row => (row.currentVersionId ? [row.currentVersionId] : [])))))
    : []).map(version => [version.id, version]));
  const out: RosterSummary[] = [];
  for (const row of rows) {
    const members = await membersOf(ctx, row.crewIds, row.dateFrom, row.dateTo);
    const reached = members.length === 0 ? new Map() : await reachable<{ id: Id }>(ctx, members, { id: ['directory'] }, async ids => new Map(ids.map(id => [id, { id }])));
    if (members.length > 0 && reached.size === 0) continue;
    const version = row.currentVersionId ? versions.get(row.currentVersionId) ?? null : null;
    let unpublished = version === null;
    if (version) {
      const inForce = await entriesOf(ctx, version.id);
      unpublished = inForce.length !== row.draft.length
        || row.draft.some(shift => !inForce.some(entry => entry.relationshipId === shift.relationshipId && entry.date === shift.date && entry.kind === shift.kind && entry.label === shift.label));
    }
    out.push({
      id: row.id,
      name: row.name,
      establishmentId: row.establishmentId,
      crews: row.crewIds.map(id => ({ id, name: crewNames.get(id) ?? '' })),
      from: row.dateFrom,
      to: row.dateTo,
      currentNumber: version?.number ?? null,
      publishedAt: version?.publishedAt ?? null,
      unpublished,
      members: reached.size,
    });
  }
  return out;
});

/** The Roster Versions of a roster, newest first, with their changes and findings about the members the viewer reaches. */
export const rosterVersions = defineQuery('worktime.rosterVersions', async (ctx, input: { rosterId: Id }): Promise<readonly RosterVersionSummary[]> => {
  const row = await findRoster(ctx, input.rosterId);
  const versions = await ctx.tx.select().from(worktimeRosterVersion)
    .where(and(eq(worktimeRosterVersion.organizationId, ctx.organization.id), eq(worktimeRosterVersion.rosterId, row.id)))
    .orderBy(desc(worktimeRosterVersion.number));
  const ids = new Set(versions.flatMap(version => [...version.changes.map(change => change.relationshipId), ...version.findings.flatMap(item => (item.relationshipId ? [item.relationshipId] : []))]));
  const members: Member[] = [];
  for (const id of ids) {
    const facts = await people(ctx).employment(ctx, { relationshipId: id });
    if (facts) members.push({ relationshipId: id, personId: facts.personId, legalEntityId: facts.legalEntityId, start: facts.start, end: facts.end, crewIds: [], memberships: [] });
  }
  const reached = members.length === 0 ? new Map() : await reachable<{ id: Id }>(ctx, members, { id: ['time'] }, async list => new Map(list.map(id => [id, { id }])));
  return versions.map(version => ({
    id: version.id,
    number: version.number,
    publishedAt: version.publishedAt,
    publishedBy: version.publishedBy,
    changes: version.changes.filter(change => reached.has(change.relationshipId)),
    findings: version.findings.filter(item => item.relationshipId === null || reached.has(item.relationshipId)),
    overrideReason: version.overrideReason ?? null,
  }));
});

// ---------------------------------------------------------------------------------------------
// The worker's own roster

/** One of the worker's days: the expectation, and whether a published roster planned it. */
export interface MyRosterDay {
  readonly date: LocalDate;
  readonly state: ExpectedDay['state'];
  readonly kind: ExpectedDay['kind'];
  readonly zone: string;
  /** The planned work and standby, in instants. */
  readonly segments: readonly { readonly kind: 'work' | 'break' | 'standby'; readonly from: Instant; readonly to: Instant }[];
  readonly fromRoster: boolean;
  readonly label: string | null;
  /** A publication changed this day inside the notice window. */
  readonly late: boolean;
}

/** A row of the Crew's published roster: a name and a code per date, `unavailable` without a reason. */
export interface CrewRosterRow {
  readonly relationshipId: Id;
  readonly name: string | null;
  readonly self: boolean;
  readonly cells: readonly { readonly date: LocalDate; readonly code: string | null; readonly kind: PlannedKind | null; readonly unavailable: boolean }[];
}

export interface MyRosterRelationship {
  readonly relationshipId: Id;
  readonly days: readonly MyRosterDay[];
  /** The Crew's published roster, when the Crew shows it to its members; `null` otherwise. */
  readonly crew: { readonly id: Id; readonly name: string; readonly rows: readonly CrewRosterRow[] } | null;
}

export interface MyRosterView {
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly relationships: readonly MyRosterRelationship[];
}

/** The longest range `myRoster` returns at once. */
const MY_RANGE_DAYS = 42;

/** The Crew a relationship is in on a date, from its Arrangement. */
async function crewOn(ctx: OperationContext, relationshipId: Id, date: LocalDate): Promise<Id | null> {
  const [row] = await ctx.tx.select({ crewId: worktimeArrangement.crewId }).from(worktimeArrangement).where(and(
    eq(worktimeArrangement.organizationId, ctx.organization.id),
    eq(worktimeArrangement.subjectId, relationshipId),
    isNull(worktimeArrangement.supersededAt),
    lte(worktimeArrangement.validFrom, date),
    or(isNull(worktimeArrangement.validTo), gt(worktimeArrangement.validTo, date)),
  ));
  return row?.crewId ?? null;
}

/** The Crew's published roster over a range, as its members may see it. */
async function crewRoster(ctx: OperationContext, crewId: Id, self: Id, from: LocalDate, to: LocalDate): Promise<MyRosterRelationship['crew']> {
  const [crew] = await crewsOf(ctx, [crewId]);
  if (!crew || !crew.rosterVisible) return null;
  const members = await membersOf(ctx, [crewId], from, to);
  const ids = members.map(member => member.relationshipId);
  const planned = await plannedInForce(ctx, { relationshipIds: ids, from, to });
  const codes = await templatesOfVersions(ctx, planned.flatMap(item => (item.templateVersionId ? [item.templateVersionId] : [])));
  const unavailable = new Set<string>();
  const source = registeredAbsenceSource();
  if (source) {
    const answer = await source.excused(ctx, { relationshipIds: ids, from, to }).catch(() => ({ state: 'unavailable' as const }));
    const intervals = answer.state === 'known' ? answer.intervals : [];
    for (const item of intervals.filter(entry => entry.wholeDay && !entry.provisional)) unavailable.add(`${item.relationshipId}:${item.date}`);
  }
  const names = await people(ctx).displayNames(ctx, { personIds: members.map(member => member.personId), purpose: 'everyday' });
  const days = datesOf(from, to);
  const rows: CrewRosterRow[] = members.map(member => ({
    relationshipId: member.relationshipId,
    name: names.get(member.personId) ?? null,
    self: member.relationshipId === self,
    cells: days.map((date) => {
      const shift = planned.find(item => item.relationshipId === member.relationshipId && item.date === date) ?? null;
      const away = unavailable.has(`${member.relationshipId}:${date}`);
      const template = shift?.templateVersionId ? codes.get(shift.templateVersionId) ?? null : null;
      if (away || !shift) return { date, code: null, kind: null, unavailable: away };
      return { date, code: template?.code ?? shift.label, kind: shift.kind, unavailable: false };
    }),
  })).sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''));
  return { id: crew.id, name: crew.name, rows };
}

/** The worker's own days of a range (default: today and the next four weeks) and their Crew's published roster. */
export const myRoster = defineQuery('worktime.myRoster', async (ctx, input: { from?: LocalDate | null; to?: LocalDate | null }): Promise<MyRosterView> => {
  const from = input.from ?? worktimeToday(ctx);
  const to = input.to ?? LocalDate.addDays(from, 27);
  if (LocalDate.compare(to, from) < 0) throw refuse('invalid_input', 'range_order', ['to']);
  if (LocalDate.daysBetween(from, to) >= MY_RANGE_DAYS) throw refuse('invalid_input', 'range_too_long', ['to'], { max: MY_RANGE_DAYS });
  const access = await accessContext(ctx);
  const subjects: { id: Id; personId: Id; legalEntityId: Id }[] = [];
  for (const id of access.relationshipIds) {
    const facts = await people(ctx).employment(ctx, { relationshipId: id });
    if (facts) subjects.push({ id, personId: facts.personId, legalEntityId: facts.legalEntityId });
  }
  const read = await readAboutRelationships<{ days: MyRosterDay[] }>(ctx, {
    capability: 'huvela.self.use',
    subjects,
    fields: { days: ['time'] },
    async load(ids) {
      const load = await loadExpectedDays(ctx, { relationshipIds: ids, from, to });
      const late = new Set<string>();
      const versions = await ctx.tx.select({ changes: worktimeRosterVersion.changes }).from(worktimeRosterVersion).where(and(
        eq(worktimeRosterVersion.organizationId, ctx.organization.id),
        lte(worktimeRosterVersion.dateFrom, to),
        gte(worktimeRosterVersion.dateTo, from),
      ));
      for (const change of versions.flatMap(version => version.changes).filter(item => item.late)) late.add(`${change.relationshipId}:${change.date}`);
      const labels = new Map((await plannedInForce(ctx, { relationshipIds: ids, from, to })).map(item => [`${item.relationshipId}:${item.date}`, item.label]));
      return new Map(ids.map(id => [id, {
        days: [...(load.days.get(id)?.values() ?? [])].map(day => ({
          date: day.date,
          state: day.state,
          kind: day.kind,
          zone: day.zone,
          segments: day.segments.map(segment => ({ kind: segment.kind, from: segment.from, to: segment.to })),
          fromRoster: day.pins.rosterVersionId !== null,
          label: labels.get(`${id}:${day.date}`) ?? null,
          late: late.has(`${id}:${day.date}`),
        })),
      }]));
    },
  });
  const relationships: MyRosterRelationship[] = [];
  for (const subject of subjects) {
    const value = read.get(subject.id);
    if (!value) continue;
    const crewId = await crewOn(ctx, subject.id, from);
    relationships.push({ relationshipId: subject.id, days: value.days ?? [], crew: crewId ? await crewRoster(ctx, crewId, subject.id, from, to) : null });
  }
  return { from, to, relationships };
});
