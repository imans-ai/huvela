/**
 * A Roster and its draft: `saveRoster` creates a roster of one Establishment, its Crews and a
 * range, and replaces its draft with the shifts the planner painted. Painting changes the draft
 * only; nothing a worker sees changes until `publishRoster`.
 *
 * Every shift is for a member of one of the roster's Crews on that date (membership is the
 * Arrangement's `crewId`), inside the range, `work` with a Shift Template or ad-hoc segments,
 * `standby` with standby segments, or `rest`. The planner needs `huvela.rosters.plan` about every
 * relationship whose shifts the save changes: a manager for current reports, a specialist through
 * a Grant. Shifts of the other members are kept as they were.
 */
import { and, eq } from 'drizzle-orm';
import { authorize } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { getEstablishment } from '../../../kernel/structure';
import { LocalDate, LocalTime } from '../../../kernel/time';
import { type Segment, type ShiftTemplateContent, checkTemplate } from '../arrangements/domain/schedules';
import type { PlannedKind } from './domain/checks';
import { MAX_ROSTER_DAYS, PLAN_CAPABILITY, refuse, rosterKind } from './kinds';
import { type Member, covers, crewsOf, membersOf, templatesById } from './members';
import { type DraftShift, worktimeRoster } from './schema';

export type RosterRow = typeof worktimeRoster.$inferSelect;

/** An ad-hoc segment in wall time (`nextDay`: it starts or ends the day after the shift's date). */
export interface AdHocSegmentInput {
  readonly kind: 'work' | 'break' | 'standby';
  readonly from: string;
  readonly fromNextDay?: boolean;
  readonly to: string;
  readonly toNextDay?: boolean;
  readonly location?: 'remote' | 'on_premises' | null;
}

export interface DraftShiftInput {
  readonly relationshipId: Id;
  readonly date: LocalDate;
  readonly kind: PlannedKind;
  readonly templateId?: Id | null;
  readonly segments?: readonly AdHocSegmentInput[] | null;
  readonly label?: string | null;
}

export interface SaveRosterInput {
  /** Absent: a new roster. */
  readonly rosterId?: Id | null;
  readonly establishmentId: Id;
  readonly name: string;
  readonly crewIds: readonly Id[];
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly shifts: readonly DraftShiftInput[];
}

/** The punch window ad-hoc segments get: two hours either side, as the standard day. */
const AD_HOC_WINDOW = { leadSeconds: 2 * 3600, lagSeconds: 2 * 3600 };

function adHocContent(segments: readonly AdHocSegmentInput[], field: readonly (string | number)[]): ShiftTemplateContent {
  const parsed: Segment[] = segments.map((segment, index) => {
    let from: LocalTime;
    let to: LocalTime;
    try {
      from = LocalTime.parse(segment.from);
      to = LocalTime.parse(segment.to);
    }
    catch {
      throw refuse('invalid_input', 'segment_time', [...field, 'segments', index]);
    }
    const wall = (time: LocalTime, next: boolean | undefined) => ({ day: (next ? 1 : 0) as 0 | 1, time });
    if (segment.kind === 'standby') return { kind: 'standby', from: wall(from, segment.fromNextDay), to: wall(to, segment.toNextDay), location: segment.location ?? 'remote' };
    if (segment.kind === 'break') {
      const start = wall(from, segment.fromNextDay);
      const end = wall(to, segment.toNextDay);
      const duration = (end.day * 86_400 + LocalTime.secondOfDay(end.time)) - (start.day * 86_400 + LocalTime.secondOfDay(start.time));
      return { kind: 'break', from: start, to: end, durationSeconds: duration, paid: false, recording: 'punched' };
    }
    return { kind: 'work', from: wall(from, segment.fromNextDay), to: wall(to, segment.toNextDay) };
  });
  return { segments: parsed, attribution: 'start_date', punchWindow: AD_HOC_WINDOW, holidayTreatment: 'off' };
}

/** Checks one shift's shape and turns it into the draft's form. */
function draftShift(input: DraftShiftInput, index: number, range: { from: LocalDate; to: LocalDate }): DraftShift {
  const field = ['shifts', index];
  if (LocalDate.compare(input.date, range.from) < 0 || LocalDate.compare(input.date, range.to) > 0) throw refuse('invalid_input', 'shift_outside_range', [...field, 'date']);
  const label = input.label?.trim() ? input.label.trim().slice(0, 40) : null;
  if (input.kind === 'rest') {
    if (input.templateId || (input.segments && input.segments.length > 0)) throw refuse('invalid_input', 'rest_has_no_segments', field);
    return { relationshipId: input.relationshipId, date: input.date, kind: 'rest', templateId: null, content: null, label };
  }
  if (input.templateId && input.segments && input.segments.length > 0) throw refuse('invalid_input', 'template_or_segments', field);
  if (input.templateId) {
    if (input.kind === 'standby') throw refuse('invalid_input', 'standby_needs_segments', field);
    return { relationshipId: input.relationshipId, date: input.date, kind: input.kind, templateId: input.templateId, content: null, label };
  }
  if (!input.segments || input.segments.length === 0) throw refuse('invalid_input', 'shift_needs_template', field);
  const content = adHocContent(input.segments, field);
  if (input.kind === 'standby') {
    if (content.segments.some(segment => segment.kind !== 'standby')) throw refuse('invalid_input', 'standby_needs_segments', field);
    const ordered = content.segments.every((segment, at) => {
      const previous = content.segments[at - 1];
      const start = segment.from === null ? 0 : segment.from.day * 86_400 + LocalTime.secondOfDay(segment.from.time);
      const end = segment.to === null ? 0 : segment.to.day * 86_400 + LocalTime.secondOfDay(segment.to.time);
      const previousEnd = previous?.to ? previous.to.day * 86_400 + LocalTime.secondOfDay(previous.to.time) : -1;
      return end > start && start >= previousEnd;
    });
    if (!ordered) throw refuse('invalid_input', 'segment_order', [...field, 'segments']);
  }
  else {
    const [issue] = checkTemplate(content);
    if (issue) throw refuse('invalid_input', issue.rule, [...field, ...issue.field]);
  }
  return { relationshipId: input.relationshipId, date: input.date, kind: input.kind, templateId: null, content, label };
}

/** JSON with sorted keys. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/** The relationships whose shifts differ between two drafts. */
export function changedRelationships(before: readonly DraftShift[], after: readonly DraftShift[]): Set<Id> {
  const of = (list: readonly DraftShift[]) => {
    const out = new Map<Id, string[]>();
    for (const shift of list) out.set(shift.relationshipId, [...(out.get(shift.relationshipId) ?? []), canonical(shift)]);
    return new Map([...out].map(([id, items]) => [id, items.sort().join('|')]));
  };
  const a = of(before);
  const b = of(after);
  return new Set([...a.keys(), ...b.keys()].filter(id => a.get(id) !== b.get(id)));
}

export async function findRoster(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<RosterRow> {
  const query = ctx.tx.select().from(worktimeRoster).where(and(eq(worktimeRoster.organizationId, ctx.organization.id), eq(worktimeRoster.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw refuse('not_found', 'roster_not_found', ['rosterId']);
  return row;
}

/** The subject the access kernel decides a write about a member by. */
export const memberSubject = (member: Pick<Member, 'personId' | 'relationshipId' | 'legalEntityId'>) => ({
  personId: member.personId,
  relationshipId: member.relationshipId,
  legalEntityId: member.legalEntityId,
});

/** A relationship's anchors from the people port, `null` when it is unknown. */
export async function anchorsOf(ctx: OperationContext, relationshipId: Id): Promise<Pick<Member, 'personId' | 'relationshipId' | 'legalEntityId'> | null> {
  const facts = await people(ctx).employment(ctx, { relationshipId });
  return facts ? { relationshipId, personId: facts.personId, legalEntityId: facts.legalEntityId } : null;
}

/**
 * Writes a roster and its draft; the command and the demo come here. `authorize: false` is the
 * demo's: the story's planner is the system, not a person with a population.
 */
export async function writeRoster(ctx: CommandContext, input: SaveRosterInput & { readonly newId?: Id }, options: { readonly authorize?: boolean } = {}): Promise<RosterRow> {
  const existing = input.rosterId ? await findRoster(ctx, input.rosterId, { lock: true }) : null;
  if (existing) {
    ctx.expectVersion(existing.version);
    if (existing.establishmentId !== input.establishmentId) throw refuse('invalid_input', 'establishment_fixed', ['establishmentId']);
  }
  const name = input.name.trim();
  if (name.length === 0 || name.length > 120) throw refuse('invalid_input', 'name_required', ['name']);
  const days = LocalDate.daysBetween(input.from, input.to);
  if (days < 0) throw refuse('invalid_input', 'range_order', ['to']);
  if (days >= MAX_ROSTER_DAYS) throw refuse('invalid_input', 'range_too_long', ['to'], { max: MAX_ROSTER_DAYS });
  const establishment = await getEstablishment(ctx, { id: input.establishmentId }).catch(() => null);
  if (!establishment) throw refuse('not_found', 'establishment_not_found', ['establishmentId']);
  const crewIds = [...new Set(input.crewIds)];
  if (crewIds.length === 0) throw refuse('invalid_input', 'crews_required', ['crewIds']);
  const crews = await crewsOf(ctx, crewIds);
  if (crews.length !== crewIds.length) throw refuse('invalid_input', 'crew_not_found', ['crewIds']);
  if (crews.some(crew => crew.establishmentId !== input.establishmentId)) throw refuse('invalid_input', 'crew_other_establishment', ['crewIds']);

  const shifts = input.shifts.map((shift, index) => draftShift(shift, index, input));
  const seen = new Set<string>();
  shifts.forEach((shift, index) => {
    const key = `${shift.relationshipId}:${shift.date}`;
    if (seen.has(key)) throw refuse('invalid_input', 'shift_twice', ['shifts', index]);
    seen.add(key);
  });
  await templatesById(ctx, [...new Set(shifts.flatMap(shift => (shift.templateId ? [shift.templateId] : [])))]);
  const members = await membersOf(ctx, crewIds, input.from, input.to);
  const byRelationship = new Map(members.map(member => [member.relationshipId, member]));
  shifts.forEach((shift, index) => {
    const member = byRelationship.get(shift.relationshipId);
    if (!member || !member.memberships.some(item => covers(item, shift.date))) throw refuse('invalid_input', 'not_crew_member', ['shifts', index, 'relationshipId']);
  });

  const before = existing?.draft ?? [];
  for (const relationshipId of options.authorize === false ? [] : changedRelationships(before, shifts)) {
    // A member who has left the Crews since keeps their anchors in the people area: clearing their shifts is still a write about them.
    const member = byRelationship.get(relationshipId) ?? await anchorsOf(ctx, relationshipId);
    if (member) await authorize(ctx, { capability: PLAN_CAPABILITY, subject: memberSubject(member), classes: ['time'] });
  }

  if (!existing) {
    const [row] = await ctx.tx.insert(worktimeRoster).values({
      id: input.newId ?? newId(),
      organizationId: ctx.organization.id,
      establishmentId: input.establishmentId,
      name,
      crewIds,
      dateFrom: input.from,
      dateTo: input.to,
      draft: shifts,
    }).returning();
    await recordAuditEvent(ctx, {
      action: 'worktime.roster.created',
      subject: { kind: rosterKind, id: row!.id },
      changes: [{ table: worktimeRoster, id: row!.id, fields: [worktimeRoster.name, worktimeRoster.establishmentId, worktimeRoster.dateFrom, worktimeRoster.dateTo, worktimeRoster.draft] }],
    });
    return row!;
  }
  const [row] = await ctx.tx.update(worktimeRoster).set({ name, crewIds, dateFrom: input.from, dateTo: input.to, draft: shifts, version: existing.version + 1 })
    .where(and(eq(worktimeRoster.organizationId, ctx.organization.id), eq(worktimeRoster.id, existing.id))).returning();
  await recordAuditEvent(ctx, {
    action: 'worktime.roster.draft_saved',
    subject: { kind: rosterKind, id: existing.id },
    changes: [{
      table: worktimeRoster,
      id: existing.id,
      fields: [
        { column: worktimeRoster.name, from: existing.name, to: name },
        { column: worktimeRoster.dateFrom, from: existing.dateFrom, to: input.from },
        { column: worktimeRoster.dateTo, from: existing.dateTo, to: input.to },
        worktimeRoster.draft,
      ],
    }],
  });
  return row!;
}

/** Creates a roster, or replaces an existing roster's draft (send its version). */
export const saveRoster = defineCommand('worktime.saveRoster', async (ctx, input: SaveRosterInput): Promise<{ id: Id; version: number }> => {
  const row = await writeRoster(ctx, input);
  return { id: row.id, version: row.version };
});
