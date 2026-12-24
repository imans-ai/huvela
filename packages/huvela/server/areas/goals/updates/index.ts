/**
 * Operation group `updates` of the `goals` area, server side, re-exported by the area's entry point
 * (`server/areas/goals/index.ts`).
 *
 * Commands (each refuses with a typed error naming the field):
 * - `postUpdate(ctx, { goalId, asOf, status?, note?, readings?, evidence? })`: a Goal Update of an
 *   active goal, by its owner (or Accountable), by the manager or a Goals Steward for them
 *   (labelled, the owner told; the status only where the cycle allows it), or by a Reporter
 *   (Readings of their lines alone). Send an idempotency key.
 * - `correctUpdate(ctx, { updateId, reason, … })`: the author's correction, a new update that
 *   supersedes theirs; the trail is kept.
 * - `recordHandoverNote(ctx, { goalId, text })`: the previous manager's one note per goal, within 30
 *   days of a change of manager; the person and the new manager see it in their Inbox.
 *
 * Reads: `goalUpdates(ctx, { goalId })` (the history, the status, Stale, what the viewer may post),
 * `teamGoals(ctx, { cycleId? })` (one row per report, ordered by what needs action, never by
 * progress), `attention(ctx, { cycleId? })` (the viewer's worklist, at read time).
 *
 * For the other groups: `goalMeasures` / `measure` (the standing Readings, status, Stale and what
 * is owed, which the plans group's cards read), `dutiesOf`, `scheduleReminder`.
 *
 * Registered by the composition file: the notification types `goals.updates_due` and
 * `goals.update_recorded_for_you`, the due work `goals.updateSlot`, the Involvement Rule
 * `goals.handover`, and the Home cards `goals.mine` and `goals.team`.
 *
 * Hidden: who may write what and for whom, the checks of each Reading against its line,
 * corrections, slots in the cycle's time zone, the grace period, leave pausing Stale, the
 * reminders' keys, the previous manager's window.
 */
export { correctUpdate, postUpdate } from './updates';
export type { CorrectUpdateInput, PostUpdateInput } from './updates';
export { goalUpdates } from './reads';
export type { GoalUpdatesView, HandoverNoteView, PersonName, ReadingView, UpdateView } from './reads';
export { recordHandoverNote, HANDOVER_ROLES, HANDOVER_RULE, handoverMembers } from './handover';
export type { HandoverNoteRecorded } from './handover';
export { ATTENTION_KINDS, teamGoals } from './team';
export type { AttentionKind, AttentionRow, TeamGoals, TeamRow } from './team';
export { TEAM_FLAGS, orderTeam } from './domain/team';
export type { TeamFlag } from './domain/team';
export { DECLARED_STATUSES } from './domain/update';
export type { DeclaredStatus } from './domain/update';
export { goalMeasures, measure } from './measures';
export type { GoalMeasures } from './measures';
export { dutiesOf, remindSlot, scheduleReminder } from './reminders';
export type { Duty } from './reminders';
export { goalUpdateKind, recordedForYouType, updateSlotWork, updatesDueType } from './kinds';
export { hasSomething, mineCardData, teamCardData } from './home';
export type { MineCardData, TeamCardData } from './home';
export { registerUpdates } from './registration';
export * as updateInputs from './inputs';
