/**
 * What a person owes in Goal Updates and the reminder of each slot.
 *
 * - `dutiesOf(ctx, personId)`: the active goals of open cycles the person answers for: those of
 *   their own relationships, the collective goals they are Accountable for, and the Key Results they
 *   report (a Reporter owes a Reading of their line in the slot, nothing else). Each with the slot
 *   it is expected in today, whether it is owed and whether it is Stale.
 * - `scheduleReminder(ctx, personId)`: one due work per person and slot (`goals.updateSlot`, keyed
 *   by person and slot start, across cycles), at 09:00 on the slot's last day in the cycle's time
 *   zone; scheduling it again moves it. Called when a goal is activated, when an update is posted,
 *   and by the reminder itself for the next slot.
 * - `remindSlot`: the handler. It re-reads what is owed in that slot; if anything is, and the person
 *   is not away today, it sends one `goals.updates_due` with the count (once per slot), then
 *   schedules the next slot. Nothing is sent after a relationship ended, and nothing goes to HR or
 *   to the manager about one person's updates.
 */
import { and, eq, inArray, isNotNull, or } from 'drizzle-orm';
import { absenceOverlays, personKind } from '../../people';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { people } from '../../../kernel/people-port';
import { type DueWork, schedule } from '../../../kernel/scheduler';
import { Instant, LocalDate, LocalTime, TimeZone, today } from '../../../kernel/time';
import { goalsCycle } from '../cycles/schema';
import { goalsGoal, goalsKeyResult } from '../plans/schema';
import { type Slot, declaredSince, slotsOf } from './domain/cadence';
import { updateSlotWork, updatesDueType } from './kinds';
import { measure } from './measures';

export interface Duty {
  readonly goalId: Id;
  /** Why the person answers for it: as the owner (or Accountable), or as the Reporter of some lines. */
  readonly as: 'owner' | 'reporter';
  readonly slot: Slot | null;
  readonly owed: boolean;
  readonly stale: boolean;
  /** The goal's slots still to come, for the reminder. */
  readonly slots: readonly Slot[];
  readonly timeZone: TimeZone;
}

const REMINDER_TIME = LocalTime.of(9, 0);

const MEASURED = {
  id: goalsGoal.id,
  cycleId: goalsGoal.cycleId,
  state: goalsGoal.state,
  ownerRelationshipId: goalsGoal.ownerRelationshipId,
  accountableRelationshipId: goalsGoal.accountableRelationshipId,
  startsOn: goalsGoal.startsOn,
  dueOn: goalsGoal.dueOn,
  activatedOn: goalsGoal.activatedOn,
  ownerPersonId: goalsGoal.ownerPersonId,
  accountablePersonId: goalsGoal.accountablePersonId,
};

/** The goals a person answers for in updates today, with what is owed in the current slot. */
export async function dutiesOf(ctx: OperationContext, personId: Id): Promise<Duty[]> {
  const organizationId = ctx.organization.id;
  const reported = await ctx.tx.select({ goalId: goalsKeyResult.goalId, id: goalsKeyResult.id, reporterRelationshipId: goalsKeyResult.reporterRelationshipId }).from(goalsKeyResult)
    .where(and(
      eq(goalsKeyResult.organizationId, organizationId),
      eq(goalsKeyResult.reporterPersonId, personId),
      eq(goalsKeyResult.state, 'active'),
      eq(goalsKeyResult.source, 'update'),
    ));
  const rows = await ctx.tx.select(MEASURED).from(goalsGoal)
    .innerJoin(goalsCycle, and(eq(goalsCycle.organizationId, goalsGoal.organizationId), eq(goalsCycle.id, goalsGoal.cycleId)))
    .where(and(
      eq(goalsGoal.organizationId, organizationId),
      eq(goalsGoal.state, 'active'),
      eq(goalsCycle.state, 'open'),
      or(
        eq(goalsGoal.ownerPersonId, personId),
        and(isNotNull(goalsGoal.accountablePersonId), eq(goalsGoal.accountablePersonId, personId)),
        reported.length > 0 ? inArray(goalsGoal.id, [...new Set(reported.map(row => row.goalId))]) : undefined,
      ),
    ));
  const { measures, cycles } = await measure(ctx, rows);
  const reporterGone = new Set<Id>();
  for (const relationshipId of new Set(reported.flatMap(row => (row.reporterRelationshipId ? [row.reporterRelationshipId] : [])))) {
    const facts = await people(ctx).employment(ctx, { relationshipId });
    if (!facts || (facts.end !== null && LocalDate.isBefore(facts.end, today(ctx.clock, TimeZone.utc)))) reporterGone.add(relationshipId);
  }
  const out: Duty[] = [];
  for (const row of rows) {
    const measured = measures.get(row.id);
    const cycle = cycles.get(row.cycleId);
    if (!measured?.cadence || !cycle) continue;
    const owner = row.ownerPersonId === personId || (row.ownerRelationshipId === null && row.accountablePersonId === personId);
    const slots = slotsOf(measured.cadence);
    if (owner) {
      out.push({ goalId: row.id, as: 'owner', slot: measured.slot, owed: measured.owed, stale: measured.stale, slots, timeZone: cycle.timeZone });
      continue;
    }
    const lines = reported.filter(line => line.goalId === row.id && !(line.reporterRelationshipId && reporterGone.has(line.reporterRelationshipId)));
    if (lines.length === 0) continue;
    const slot = measured.slot;
    const owed = slot !== null && lines.some(line => !declaredSince(slot, measured.readingsOf(line.id).map(reading => reading.asOf)));
    out.push({ goalId: row.id, as: 'reporter', slot, owed, stale: false, slots, timeZone: cycle.timeZone });
  }
  return out;
}

const reminderAt = (slot: Slot, timeZone: TimeZone): Instant => Instant.fromLocal(slot.end, REMINDER_TIME, timeZone, 'compatible');

/** Schedules (or moves) the person's next slot reminder: the earliest slot of their goals whose reminder is still ahead. */
export async function scheduleReminder(ctx: CommandContext, personId: Id): Promise<void> {
  const now = ctx.clock.now();
  let next: { slot: Slot; timeZone: TimeZone; at: Instant } | null = null;
  for (const duty of await dutiesOf(ctx, personId)) {
    const slot = duty.slots.find(item => Instant.compare(reminderAt(item, duty.timeZone), now) > 0);
    if (!slot) continue;
    const at = reminderAt(slot, duty.timeZone);
    if (!next || Instant.compare(at, next.at) < 0) next = { slot, timeZone: duty.timeZone, at };
  }
  if (!next) return;
  await schedule(ctx, updateSlotWork, {
    subject: { kind: personKind, id: personId },
    key: `${personId}:${next.slot.start}`,
    due: { date: next.slot.end, time: REMINDER_TIME, timeZone: next.timeZone },
    payload: { personId, slotStart: next.slot.start },
  });
}

/** Whether every relationship of the person in force today is away for the whole day. */
async function awayToday(ctx: OperationContext, personId: Id): Promise<boolean> {
  const on = today(ctx.clock, TimeZone.utc);
  const relationships = await people(ctx).relationshipsOf(ctx, { personId, on });
  if (relationships.length === 0) return true;
  for (const relationship of relationships) {
    let away = false;
    for (const overlay of absenceOverlays()) {
      const absence = (await overlay.away(ctx, { relationshipIds: [relationship.relationshipId], date: on })).get(relationship.relationshipId);
      if (absence?.coverage === 'full_day') away = true;
    }
    if (!away) return false;
  }
  return true;
}

/** The reminder of one slot: what is owed in it, once, then the next slot. */
export async function remindSlot(ctx: CommandContext, work: DueWork<{ personId: Id; slotStart: LocalDate }>): Promise<void> {
  const { personId, slotStart } = work.payload;
  const owed = (await dutiesOf(ctx, personId)).filter(duty => duty.owed && duty.slot?.start === slotStart);
  if (owed.length > 0 && !(await awayToday(ctx, personId))) {
    await emit(ctx, {
      type: updatesDueType,
      recipients: [{ personId }],
      subject: { kind: personKind, id: personId, personId },
      params: { count: owed.length },
      key: `updates-due:${personId}:${slotStart}`,
    });
  }
  await scheduleReminder(ctx, personId);
}
