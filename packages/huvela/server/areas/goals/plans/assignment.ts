import { z } from 'zod';
import type { CommandContext } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { requestAcknowledgement } from '../../../kernel/inbox';
import { defineNotificationType, emit } from '../../../kernel/notifications';
import { people } from '../../../kernel/people-port';
import { type DueWork, defineWorkKind, schedule } from '../../../kernel/scheduler';
import { LocalDate, LocalTime } from '../../../kernel/time';
import { type CycleRow, cycleToday, requireCycle } from '../cycles/cycles';
import { GOALS_USE, goalKind } from '../cycles/kinds';
import { type GoalRow, findGoal } from './goals';

export const acknowledgementReminder = defineWorkKind('goals.acknowledgementReminder', z.object({ goalId: Id.schema }));

export const assignmentReminderType = defineNotificationType({
  key: 'goals.assignment_reminder',
  labelKey: 'huvela.goals.plans.lifecycle.assignment_reminder',
  titleKey: 'huvela.goals.plans.lifecycle.assignment_reminder',
  sensitivity: 'sensitive',
  mandatory: true,
  channels: ['in_app'],
  capability: GOALS_USE,
  link: ({ subject }) => `/huvela/me/goals/${subject.id}`,
});

const assignmentSubject = (row: GoalRow) => ({
  kind: goalKind,
  id: row.id,
  personId: row.ownerPersonId,
  relationshipId: row.ownerRelationshipId,
  legalEntityId: row.ownerLegalEntityId,
});

export async function requestGoalAcknowledgement(ctx: CommandContext, row: GoalRow, cycle: CycleRow) {
  if (row.setBy !== 'manager' || !row.ownerPersonId || row.visibility === 'confidential') return;
  await requestAcknowledgement(ctx, {
    key: 'goals.assigned_goal',
    subject: assignmentSubject(row),
    recipients: [row.ownerPersonId],
    titleKey: 'huvela.goals.plans.lifecycle.assigned',
    link: `/huvela/me/goals/${row.id}`,
  });
  await schedule(ctx, acknowledgementReminder, {
    subject: { kind: goalKind, id: row.id },
    key: row.id,
    due: { date: LocalDate.addDays(cycleToday(ctx, cycle), 7), time: LocalTime.of(9, 0), timeZone: cycle.timeZone },
    payload: { goalId: row.id },
  });
}

export async function remindAcknowledgement(ctx: CommandContext, work: DueWork<{ goalId: Id }>) {
  const row = await findGoal(ctx, work.payload.goalId);
  if (!row?.ownerPersonId || !row.ownerRelationshipId || row.acknowledgedAt || row.state !== 'active' || row.visibility === 'confidential') return;
  const cycle = await requireCycle(ctx, row.cycleId);
  if (cycle.state !== 'open') return;
  const [owner] = await people(ctx).relationshipFacts(ctx, { relationshipIds: [row.ownerRelationshipId], on: cycleToday(ctx, cycle) });
  if (!owner || owner.personId !== row.ownerPersonId) return;
  await emit(ctx, {
    type: assignmentReminderType,
    recipients: [{ personId: row.ownerPersonId }],
    subject: assignmentSubject(row),
    params: {},
    key: `goal-acknowledgement:${row.id}`,
  });
}
