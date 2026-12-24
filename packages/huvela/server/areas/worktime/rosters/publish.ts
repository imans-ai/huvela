/**
 * Publishing a roster: one transaction that turns the draft into an immutable Roster Version and
 * its Planned Shifts, after the Country Pack's `validateRoster` and the core's own checks, then
 * notifies each affected worker, dirties the affected days (the version is now the top layer of
 * their Expected Day) and announces the version.
 *
 * - The core refuses a relationship already in another roster's version in force for the same
 *   date (the rosters that overlap the range are locked first, in id order, so two publications
 *   cannot both place one person) and flags a change to a published version dated inside the
 *   notice window (`worktime.roster_notice_days`) as `late_roster_change`.
 * - A `block` refuses the publication; a block the pack marks overridable passes only with a
 *   reason, which the version keeps; warnings are kept on the version.
 * - The publisher needs `huvela.rosters.publish` about every relationship the version changes.
 *
 * `previewPublication` runs the same preparation without writing: the publish screen's diff and
 * findings.
 */
import { and, asc, desc, eq, gte, inArray, lte, ne } from 'drizzle-orm';
import { authorize } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { portFor } from '../../../kernel/country';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { publish } from '../../../kernel/outbox';
import { getEstablishment } from '../../../kernel/structure';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { type ContractTermsFact, facts } from '../../people';
import { readAboutRelationships } from '../arrangements/access';
import { loadExpectedDays } from '../arrangements/expected';
import type { ExpectedDay } from '../arrangements/domain/expected';
import { worktimeToday } from '../arrangements/kinds';
import { registeredAbsenceSource } from '../arrangements/ports';
import { templateSeconds } from '../arrangements/domain/schedules';
import { markDirty } from '../results/dirty';
import { resolveParameters } from '../results/resolution';
import { type CheckedShift, type MemberCheck, type RosterConstraint, type RosterFinding, shiftSegments } from './domain/checks';
import { type PlanChange, type PlanEntry, diffPlans } from './domain/plan';
import { type RosterRow, anchorsOf, findRoster, memberSubject } from './drafts';
import { PUBLISH_CAPABILITY, refuse, rosterKind } from './kinds';
import { type Member, membersOf, templatesById } from './members';
import { rosterPublished, rosterPublishedType } from './notices';
import { rosterConstraintSources, rostersPort } from './ports';
import { type RosterChange, worktimePlannedShift, worktimeRoster, worktimeRosterVersion } from './schema';

/** Huvela's notice window when no source sets `worktime.roster_notice_days`. */
export const DEFAULT_NOTICE_DAYS = 7;
const NOTICE_PARAMETER = 'worktime.roster_notice_days';
const UNKNOWN_DAY = new Set(['no_arrangement', 'not_tracked']);

/** What a publication would do, before it is written. */
export interface PublicationPreview {
  readonly rosterId: Id;
  /** The number the version would take. */
  readonly number: number;
  readonly changes: readonly RosterChange[];
  readonly findings: readonly RosterFinding[];
  /** A block nobody may override: the publication is refused. */
  readonly blocked: boolean;
  /** A block the publisher may override with a reason. */
  readonly needsOverride: boolean;
}

interface Prepared extends PublicationPreview {
  readonly entries: readonly PlanEntry[];
  readonly members: ReadonlyMap<Id, Member>;
}

/** The Planned Shifts of a version, as entries. */
export async function entriesOf(ctx: OperationContext, versionId: Id): Promise<PlanEntry[]> {
  const rows = await ctx.tx.select({
    relationshipId: worktimePlannedShift.relationshipId,
    date: worktimePlannedShift.date,
    kind: worktimePlannedShift.kind,
    templateVersionId: worktimePlannedShift.templateVersionId,
    content: worktimePlannedShift.content,
    label: worktimePlannedShift.label,
  }).from(worktimePlannedShift).where(and(eq(worktimePlannedShift.organizationId, ctx.organization.id), eq(worktimePlannedShift.rosterVersionId, versionId)));
  return rows.map(row => ({ ...row, content: row.content ?? null }));
}

/** The draft as the entries a version would hold: each painted template pinned at its current version. */
async function draftEntries(ctx: OperationContext, row: RosterRow): Promise<PlanEntry[]> {
  const templates = await templatesById(ctx, [...new Set(row.draft.flatMap(shift => (shift.templateId ? [shift.templateId] : [])))]);
  return row.draft.map((shift) => {
    const template = shift.templateId ? templates.get(shift.templateId) ?? null : null;
    return {
      relationshipId: shift.relationshipId,
      date: shift.date,
      kind: shift.kind,
      templateVersionId: template?.versionId ?? null,
      content: template?.content ?? shift.content,
      label: shift.label,
    };
  });
}

/** Planned Shifts of these relationships in other rosters' versions in force over the range. */
async function elsewhere(ctx: OperationContext, row: RosterRow, relationshipIds: readonly Id[]): Promise<{ relationshipId: Id; date: LocalDate; rosterName: string }[]> {
  if (relationshipIds.length === 0) return [];
  return ctx.tx.select({ relationshipId: worktimePlannedShift.relationshipId, date: worktimePlannedShift.date, rosterName: worktimeRoster.name })
    .from(worktimePlannedShift)
    .innerJoin(worktimeRoster, and(
      eq(worktimeRoster.organizationId, worktimePlannedShift.organizationId),
      eq(worktimeRoster.id, worktimePlannedShift.rosterId),
      eq(worktimeRoster.currentVersionId, worktimePlannedShift.rosterVersionId),
    ))
    .where(and(
      eq(worktimePlannedShift.organizationId, ctx.organization.id),
      ne(worktimePlannedShift.rosterId, row.id),
      inArray(worktimePlannedShift.relationshipId, [...relationshipIds]),
      gte(worktimePlannedShift.date, row.dateFrom),
      lte(worktimePlannedShift.date, row.dateTo),
    ));
}

/** Who acted, as a version records it. */
export function actorOf(ctx: OperationContext): string {
  if (ctx.actor.kind === 'user') return ctx.actor.userId;
  return ctx.actor.actsAsUserId ?? `machine:${ctx.actor.principalId}`;
}

const coreFinding = (code: string, severity: RosterFinding['severity'], relationshipId: Id, date: LocalDate, params: Record<string, string | number> = {}): RosterFinding =>
  ({ code, severity, overridable: false, relationshipId, date, params });

/** Reads everything a publication needs and decides it, without writing. */
async function prepare(ctx: OperationContext, row: RosterRow, preview = false): Promise<Prepared> {
  const today = worktimeToday(ctx);
  const memberList = await membersOf(ctx, row.crewIds, row.dateFrom, row.dateTo);
  const members = new Map(memberList.map(member => [member.relationshipId, member]));
  // A relationship that has left the roster's Crews since the draft was saved is not planned.
  const entries = (await draftEntries(ctx, row)).filter(entry => members.has(entry.relationshipId));
  const previous = row.currentVersionId ? await entriesOf(ctx, row.currentVersionId) : null;
  let included = (_id: Id) => true;
  if (preview) {
    const subjects = new Map(memberList.map(member => [member.relationshipId, memberSubject(member)]));
    for (const entry of previous ?? []) {
      if (subjects.has(entry.relationshipId)) continue;
      const member = await anchorsOf(ctx, entry.relationshipId);
      if (member) subjects.set(entry.relationshipId, memberSubject(member));
    }
    const visible = await readAboutRelationships<{ visible: boolean }>(ctx, {
      capability: PUBLISH_CAPABILITY,
      subjects: [...subjects].map(([id, subject]) => ({ id, personId: subject.personId, legalEntityId: subject.legalEntityId })),
      fields: { visible: ['time'] },
      load: async ids => new Map(ids.map(id => [id, { visible: true }])),
    });
    included = id => visible.get(id)?.visible === true;
  }
  const plannedEntries = entries.filter(entry => included(entry.relationshipId));
  const previousEntries = previous?.filter(entry => included(entry.relationshipId)) ?? null;
  const [last] = await ctx.tx.select({ number: worktimeRosterVersion.number }).from(worktimeRosterVersion)
    .where(and(eq(worktimeRosterVersion.organizationId, ctx.organization.id), eq(worktimeRosterVersion.rosterId, row.id)))
    .orderBy(desc(worktimeRosterVersion.number))
    .limit(1);

  const planned = [...new Set(plannedEntries.map(entry => entry.relationshipId))];
  const notice = new Map<Id, number>();
  for (const id of new Set([...planned, ...(previousEntries ?? []).map(entry => entry.relationshipId)])) {
    const resolved = await resolveParameters(ctx, { relationshipId: id, date: today, keys: [NOTICE_PARAMETER] });
    const value = resolved.values.values[NOTICE_PARAMETER];
    notice.set(id, typeof value === 'number' ? value : DEFAULT_NOTICE_DAYS);
  }
  const changes = diffPlans(previousEntries, plannedEntries, today, id => notice.get(id) ?? DEFAULT_NOTICE_DAYS);

  // What the pack reads about each member: zone, Arrangement days, absences, the week before.
  const establishment = await getEstablishment(ctx, { id: row.establishmentId });
  const port = portFor({ country: establishment.country }, rostersPort, row.dateFrom);
  const lookFrom = LocalDate.addDays(row.dateFrom, -7);
  const load = await loadExpectedDays(ctx, { relationshipIds: planned, from: lookFrom, to: row.dateTo });
  // Absences from time off directly: a rostered member's Expected Day is still `unknown` before the first publication.
  const away = new Map<Id, MemberCheck['absences'][number][]>();
  const absenceSource = registeredAbsenceSource();
  if (absenceSource && planned.length > 0) {
    const answer = await absenceSource.excused(ctx, { relationshipIds: planned, from: row.dateFrom, to: row.dateTo }).catch(() => ({ state: 'unavailable' as const }));
    for (const item of answer.state === 'known' ? answer.intervals : []) {
      if (item.provisional) continue;
      away.set(item.relationshipId, [...(away.get(item.relationshipId) ?? []), { date: item.date, wholeDay: item.wholeDay, from: item.wholeDay ? null : item.from, to: item.wholeDay ? null : item.to }]);
    }
  }
  const constraints: RosterConstraint[] = [];
  for (const source of rosterConstraintSources()) constraints.push(...await source.constraints(ctx, { relationshipIds: planned, from: row.dateFrom, to: row.dateTo }));
  const checks: MemberCheck[] = [];
  const shifts: CheckedShift[] = [];
  for (const id of planned) {
    const member = members.get(id)!;
    const days: ReadonlyMap<LocalDate, ExpectedDay> = load.days.get(id) ?? new Map<LocalDate, ExpectedDay>();
    const zoneOn = (date: LocalDate): TimeZone => days.get(date)?.zone ?? TimeZone.utc;
    const withoutArrangement: LocalDate[] = [];
    const before: MemberCheck['before'][number][] = [];
    for (const [date, day] of days) {
      if (LocalDate.compare(date, row.dateFrom) < 0) {
        const work = day.segments.filter(segment => segment.kind === 'work');
        if (work.length > 0) before.push({ date, from: work[0]!.from, to: work.at(-1)!.to });
        continue;
      }
      if (day.state === 'unknown' && day.reason !== null && UNKNOWN_DAY.has(day.reason)) withoutArrangement.push(date);
    }
    const on = LocalDate.max(row.dateFrom, member.start);
    const resolved = await resolveParameters(ctx, { relationshipId: id, date: on, keys: port.parameters });
    // Publication needs only these effective-dated facts, not access to the Person Record.
    const reading = (await facts(ctx, { relationshipId: id, date: on, groups: ['contract_terms'] })).groups.contract_terms;
    const terms = reading?.state === 'known' ? reading.value as ContractTermsFact : null;
    checks.push({
      relationshipId: id,
      zone: zoneOn(row.dateFrom),
      start: member.start,
      end: member.end,
      withoutArrangement,
      absences: away.get(id) ?? [],
      constraints: constraints.filter(item => item.relationshipId === id),
      before,
      contract: { weeklySeconds: terms?.weeklyHours == null ? null : Math.round(Number(terms.weeklyHours) * 3600), subtype: terms?.contractSubtype ?? null },
      parameters: resolved.values,
    });
    for (const entry of entries.filter(item => item.relationshipId === id)) {
      const segments = entry.content ? shiftSegments(entry.content, entry.date, zoneOn(entry.date)) : [];
      shifts.push({ relationshipId: id, date: entry.date, kind: entry.kind, segments: entry.kind === 'rest' ? [] : segments, workSeconds: entry.kind === 'work' && entry.content ? templateSeconds(entry.content) : 0 });
    }
  }
  const findings: RosterFinding[] = [...port.validateRoster({ from: row.dateFrom, to: row.dateTo, weekStartsOn: 1, shifts, members: checks })];
  for (const clash of await elsewhere(ctx, row, planned)) {
    if (entries.some(entry => entry.relationshipId === clash.relationshipId && entry.date === clash.date)) {
      findings.push(coreFinding('relationship_in_another_roster', 'block', clash.relationshipId, clash.date, { roster: clash.rosterName }));
    }
  }
  for (const change of changes.filter(item => item.late)) findings.push(coreFinding('late_roster_change', 'warn', change.relationshipId, change.date, { change: change.change }));
  findings.sort((a, b) => (a.relationshipId ?? '').localeCompare(b.relationshipId ?? '') || (a.date ?? '').localeCompare(b.date ?? '') || a.code.localeCompare(b.code));
  const blocks = findings.filter(item => item.severity === 'block');
  return {
    rosterId: row.id,
    number: (last?.number ?? 0) + 1,
    changes,
    findings,
    blocked: blocks.some(item => !item.overridable),
    needsOverride: blocks.length > 0 && blocks.every(item => item.overridable),
    entries,
    members,
  };
}

/** What a publication would do (the publish screen): the changes from the version in force and the findings. */
export const previewPublication = defineQuery('worktime.previewPublication', async (ctx, input: { rosterId: Id }): Promise<PublicationPreview> => {
  const prepared = await prepare(ctx, await findRoster(ctx, input.rosterId), true);
  return {
    rosterId: prepared.rosterId,
    number: prepared.number,
    changes: prepared.changes,
    findings: prepared.findings,
    blocked: prepared.blocked,
    needsOverride: prepared.needsOverride,
  };
});

export interface PublishRosterInput {
  readonly rosterId: Id;
  /** The reason a hard block is published anyway; refused for a block nobody may override. */
  readonly overrideReason?: string | null;
}

export interface PublishResult {
  readonly versionId: Id;
  readonly number: number;
  readonly changes: readonly RosterChange[];
  readonly findings: readonly RosterFinding[];
}

/** Locks every roster whose range overlaps this one, in id order, so concurrent publications see each other. */
async function lockOverlapping(ctx: CommandContext, row: RosterRow): Promise<void> {
  await ctx.tx.select({ id: worktimeRoster.id }).from(worktimeRoster).where(and(
    eq(worktimeRoster.organizationId, ctx.organization.id),
    lte(worktimeRoster.dateFrom, row.dateTo),
    gte(worktimeRoster.dateTo, row.dateFrom),
  )).orderBy(asc(worktimeRoster.id)).for('update');
}

/**
 * Writes a publication; the command and the demo come here (`authorize: false` is the demo's, as
 * for the draft).
 */
export async function writePublication(ctx: CommandContext, input: PublishRosterInput, options: { readonly authorize?: boolean } = {}): Promise<PublishResult> {
  const first = await findRoster(ctx, input.rosterId);
  await lockOverlapping(ctx, first);
  const row = await findRoster(ctx, input.rosterId);
  ctx.expectVersion(row.version);
  const prepared = await prepare(ctx, row);
  if (prepared.changes.length === 0) throw refuse('domain_rule_violated', 'nothing_to_publish');
  for (const relationshipId of options.authorize === false ? [] : new Set(prepared.changes.map(change => change.relationshipId))) {
    const member = prepared.members.get(relationshipId) ?? await anchorsOf(ctx, relationshipId);
    if (member) await authorize(ctx, { capability: PUBLISH_CAPABILITY, subject: memberSubject(member), classes: ['time'] });
  }
  if (prepared.blocked) throw refuse('domain_rule_violated', 'roster_blocked', null, {}, { findings: prepared.findings.filter(item => item.severity === 'block') });
  const reason = input.overrideReason?.trim() || null;
  if (prepared.needsOverride && reason === null) throw refuse('domain_rule_violated', 'roster_needs_override', ['overrideReason'], {}, { findings: prepared.findings.filter(item => item.severity === 'block') });

  const versionId = newId();
  const now = ctx.clock.now();
  await ctx.tx.insert(worktimeRosterVersion).values({
    id: versionId,
    organizationId: ctx.organization.id,
    rosterId: row.id,
    number: prepared.number,
    dateFrom: row.dateFrom,
    dateTo: row.dateTo,
    publishedAt: now,
    publishedBy: actorOf(ctx),
    findings: [...prepared.findings],
    changes: [...prepared.changes],
    overrideReason: prepared.needsOverride ? reason : null,
  });
  const values = prepared.entries.flatMap((entry) => {
    const member = prepared.members.get(entry.relationshipId);
    if (!member) return [];
    return [{
      id: newId(),
      organizationId: ctx.organization.id,
      rosterVersionId: versionId,
      rosterId: row.id,
      relationshipId: entry.relationshipId,
      personId: member.personId,
      legalEntityId: member.legalEntityId,
      date: entry.date,
      templateVersionId: entry.templateVersionId,
      kind: entry.kind,
      content: entry.content,
      label: entry.label,
    }];
  });
  if (values.length > 0) await ctx.tx.insert(worktimePlannedShift).values(values);
  await ctx.tx.update(worktimeRoster).set({ currentVersionId: versionId, version: row.version + 1 })
    .where(and(eq(worktimeRoster.organizationId, ctx.organization.id), eq(worktimeRoster.id, row.id)));
  // The event names the Planned Shifts the version changed; the unchanged ones repeat the version before.
  const changed = new Set(prepared.changes.map(change => `${change.relationshipId}:${change.date}`));
  await recordAuditEvent(ctx, {
    action: 'worktime.roster.published',
    subject: { kind: rosterKind, id: row.id },
    changes: [
      { table: worktimeRoster, id: row.id, fields: [{ column: worktimeRoster.currentVersionId, from: row.currentVersionId, to: versionId }] },
      { table: worktimeRosterVersion, id: versionId, fields: [worktimeRosterVersion.number, worktimeRosterVersion.changes, worktimeRosterVersion.findings, worktimeRosterVersion.overrideReason] },
      ...values.filter(value => changed.has(`${value.relationshipId}:${value.date}`)).map(value => ({ table: worktimePlannedShift, id: value.id, fields: [worktimePlannedShift.kind, worktimePlannedShift.content, worktimePlannedShift.label] })),
    ],
  });

  // Each affected worker: their days are dirty from the first change, and they are told.
  const byRelationship = new Map<Id, PlanChange[]>();
  for (const change of prepared.changes) byRelationship.set(change.relationshipId, [...(byRelationship.get(change.relationshipId) ?? []), change]);
  for (const [relationshipId, list] of byRelationship) {
    const member = prepared.members.get(relationshipId) ?? await anchorsOf(ctx, relationshipId);
    if (!member) continue;
    const fromOn = list[0]!.date;
    const toOn = list.at(-1)!.date;
    await markDirty(ctx, { relationshipId, legalEntityId: member.legalEntityId, from: fromOn, to: toOn, cause: 'roster' });
    await emit(ctx, {
      type: rosterPublishedType,
      recipients: [{ personId: member.personId }],
      subject: { kind: rosterKind, id: row.id, personId: member.personId, relationshipId, legalEntityId: member.legalEntityId },
      params: { fromOn, toOn, lateDays: list.filter(change => change.late).length },
      key: `worktime.roster_published:${versionId}:${relationshipId}`,
    });
  }
  await publish(ctx, rosterPublished, {
    subject: { kind: rosterKind, id: row.id },
    data: { rosterId: row.id, versionId, establishmentId: row.establishmentId, from: row.dateFrom, to: row.dateTo, relationshipIds: [...byRelationship.keys()] },
    occurredAt: now,
  });
  return { versionId, number: prepared.number, changes: prepared.changes, findings: prepared.findings };
}

/** Publishes the roster's draft as its next Roster Version (send the roster's version). */
export const publishRoster = defineCommand('worktime.publishRoster', async (ctx, input: PublishRosterInput): Promise<PublishResult> => writePublication(ctx, input));

/** An instant as the client shows a Planned Shift's span. */
export const spanOfEntry = (entry: PlanEntry, zone: TimeZone): { from: Instant; to: Instant } | null => {
  if (!entry.content || entry.kind === 'rest') return null;
  const segments = shiftSegments(entry.content, entry.date, zone);
  if (segments.length === 0) return null;
  return { from: segments[0]!.from, to: segments.reduce((max, segment) => (Instant.isAfter(segment.to, max) ? segment.to : max), segments[0]!.to) };
};
