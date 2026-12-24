/**
 * The hand-over note: when a person's manager changes inside the relationship, the previous manager
 * may leave one note per goal within 30 days, and nothing else.
 *
 * - `recordHandoverNote(ctx, { goalId, text })`: by the previous manager, on an active goal of a
 *   person who reported to them 30 days ago and does not today. The note is immutable; the person
 *   and the new manager are asked to see it in their Inbox (an Inbox Acknowledgement).
 * - The Involvement Rule `goals.handover` (role `handover_author`, registered by the composition
 *   file): the previous manager reads those goals' definition and progress for the 30 days, so that
 *   the note is written about the work; they write nothing else and keep nothing after.
 *
 * "Previous manager" is read from the people port as of today and 30 days ago: someone who reported
 * to them then and not now. A report who joined and left the team inside the 30 days is not
 * reached. Hidden: the window, the acting relationship, the Inbox recipients.
 */
import { type SQL, and, eq, inArray, ne, sql } from 'drizzle-orm';
import { type DataClass, accessContext, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { requestAcknowledgement } from '../../../kernel/inbox';
import { people } from '../../../kernel/people-port';
import { LocalDate, TimeZone, today } from '../../../kernel/time';
import { GOALS_USE, goalKind, noPermission, notFound, refuse } from '../cycles/kinds';
import { findGoal, subjectOf } from '../plans/goals';
import { goalsGoal } from '../plans/schema';
import { visibleGoals } from '../plans/visibility';
import { NOTE_MAX } from './domain/update';
import { HANDOVER_ACKNOWLEDGEMENT, HANDOVER_DAYS, goalPage } from './kinds';
import { goalsHandoverNote } from './schema';

/** The Involvement Rule of hand-over authors. */
export const HANDOVER_RULE = 'goals.handover';
export const HANDOVER_ROLES: Readonly<Record<'handover_author', readonly DataClass[]>> = { handover_author: ['performance'] };

/** The relationships that reported to one of `managers` 30 days ago and do not today, each with that manager. */
export async function formerReportsOf(ctx: OperationContext, managers: readonly Id[], on: LocalDate): Promise<Map<Id, Id>> {
  const out = new Map<Id, Id>();
  const before = LocalDate.addDays(on, -HANDOVER_DAYS);
  for (const managerRelationshipId of managers) {
    const now = new Set(await people(ctx).reports(ctx, { managerRelationshipId, on, depth: 1 }));
    for (const report of await people(ctx).reports(ctx, { managerRelationshipId, on: before, depth: 1 })) {
      if (!now.has(report) && !managers.includes(report)) out.set(report, managerRelationshipId);
    }
  }
  return out;
}

/** The members of `goals.handover`: the active goals of the actor's former reports, for the window. */
export async function handoverMembers(ctx: OperationContext, actorPersonId: Id): Promise<SQL> {
  const on = today(ctx.clock, TimeZone.utc);
  const mine = await people(ctx).relationshipsOf(ctx, { personId: actorPersonId, on });
  const former = await formerReportsOf(ctx, mine.map(item => item.relationshipId), on);
  if (former.size === 0) return sql`select null::uuid, null::text, null::date, null::date where false`;
  return sql`select ${goalsGoal.id}, 'handover_author', ${LocalDate.addDays(on, -HANDOVER_DAYS)}::date, ${LocalDate.addDays(on, 1)}::date
    from ${goalsGoal}
    where ${goalsGoal.organizationId} = ${ctx.organization.id} and ${inArray(goalsGoal.ownerRelationshipId, [...former.keys()])} and ${goalsGoal.state} = 'active'`;
}

/** An open hand-over: a goal of a former report the actor may still leave a note on, with what they may read of it. */
export interface OpenHandover {
  readonly goalId: Id;
  readonly ownerPersonId: Id;
  readonly ownerRelationshipId: Id;
  readonly title: string;
  /** The last day a note may be left (the window is counted from today, so it is at least this). */
  readonly until: LocalDate;
}

/** The goals of the actor's former reports still waiting for their hand-over note, read through the access module. */
export async function openHandovers(ctx: OperationContext): Promise<OpenHandover[]> {
  if (!ctx.can(GOALS_USE)) return [];
  const viewer = await accessContext(ctx);
  if (viewer.personId === null) return [];
  const on = today(ctx.clock, TimeZone.utc);
  const former = await formerReportsOf(ctx, viewer.relationshipIds, on);
  if (former.size === 0) return [];
  const written = new Set((await ctx.tx.select({ goalId: goalsHandoverNote.goalId }).from(goalsHandoverNote)
    .where(and(eq(goalsHandoverNote.organizationId, ctx.organization.id), eq(goalsHandoverNote.authorPersonId, viewer.personId)))).map(row => row.goalId));
  const rows = await readWithAccess(ctx, {
    capability: GOALS_USE,
    subjectKind: goalKind,
    subject: { person: goalsGoal.ownerPersonId, relationship: goalsGoal.ownerRelationshipId, legalEntity: goalsGoal.ownerLegalEntityId, record: goalsGoal.id },
    tables: goalsGoal,
    describe: { handover: true },
    query: async ({ where, select }) => ctx.tx.select({ id: goalsGoal.id, ownerPersonId: goalsGoal.ownerPersonId, ownerRelationshipId: goalsGoal.ownerRelationshipId, title: goalsGoal.title, ...select })
      .from(goalsGoal)
      .where(and(eq(goalsGoal.organizationId, ctx.organization.id), inArray(goalsGoal.ownerRelationshipId, [...former.keys()]), eq(goalsGoal.state, 'active'), ne(goalsGoal.visibility, 'confidential'), where)),
  });
  return rows
    .filter(row => !written.has(row.id) && !row.accessHidden.includes('title') && row.ownerPersonId !== null && row.ownerRelationshipId !== null)
    .map(row => ({ goalId: row.id, ownerPersonId: row.ownerPersonId!, ownerRelationshipId: row.ownerRelationshipId!, title: row.title ?? '', until: LocalDate.addDays(on, HANDOVER_DAYS - 1) }));
}

export interface HandoverNoteRecorded {
  readonly id: Id;
  readonly goalId: Id;
}

/** Leaves the one hand-over note of a previous manager on a goal. */
export const recordHandoverNote = defineCommand('goals.recordHandoverNote', async (ctx, input: { goalId: Id; text: string }): Promise<HandoverNoteRecorded> => {
  if (!ctx.can(GOALS_USE)) throw noPermission(GOALS_USE);
  const goal = await findGoal(ctx, input.goalId);
  if (!goal || goal.visibility === 'confidential') throw notFound('goal');
  const viewer = await accessContext(ctx);
  const on = today(ctx.clock, TimeZone.utc);
  const former = viewer.personId !== null && goal.ownerRelationshipId !== null ? await formerReportsOf(ctx, viewer.relationshipIds, on) : new Map<Id, Id>();
  const authorRelationshipId = goal.ownerRelationshipId ? former.get(goal.ownerRelationshipId) ?? null : null;
  if (!authorRelationshipId || viewer.personId === null) {
    if ((await visibleGoals(ctx, { kind: 'goal', goalId: goal.id })).length === 0) throw notFound('goal');
    throw refuse('no_access', 'not_previous_manager');
  }
  if (goal.state !== 'active') throw refuse('domain_rule_violated', 'goal_not_active');
  const text = input.text.trim();
  if (text.length === 0 || text.length > NOTE_MAX) throw refuse('invalid_input', 'handover_text', ['text']);
  const [existing] = await ctx.tx.select({ id: goalsHandoverNote.id }).from(goalsHandoverNote)
    .where(and(eq(goalsHandoverNote.organizationId, ctx.organization.id), eq(goalsHandoverNote.goalId, goal.id), eq(goalsHandoverNote.authorPersonId, viewer.personId)));
  if (existing) throw refuse('domain_rule_violated', 'handover_note_exists');
  const [row] = await ctx.tx.insert(goalsHandoverNote).values({
    organizationId: ctx.organization.id,
    goalId: goal.id,
    authorPersonId: viewer.personId,
    authorRelationshipId,
    recordedAt: ctx.clock.now(),
    text,
  }).returning({ id: goalsHandoverNote.id }) as [{ id: Id }];
  await recordAuditEvent(ctx, {
    action: 'goals.handover_note.recorded',
    subject: subjectOf(goal),
    changes: [{ table: goalsHandoverNote, id: row.id, fields: [goalsHandoverNote.goalId, goalsHandoverNote.authorRelationshipId] }],
  });
  const manager = await people(ctx).managerOf(ctx, { relationshipId: goal.ownerRelationshipId!, on });
  const managerPerson = manager.relationshipId ? (await people(ctx).employment(ctx, { relationshipId: manager.relationshipId }))?.personId ?? null : null;
  const recipients = [goal.ownerPersonId, managerPerson].filter((id): id is Id => id !== null && id !== viewer.personId);
  if (recipients.length > 0) {
    await requestAcknowledgement(ctx, {
      key: HANDOVER_ACKNOWLEDGEMENT,
      subject: { kind: goalKind, id: goal.id, personId: goal.ownerPersonId, relationshipId: goal.ownerRelationshipId, legalEntityId: goal.ownerLegalEntityId },
      recipients,
      titleKey: 'huvela.goals.updates.inbox.handover_note',
      link: goalPage(goal.id),
    });
  }
  return { id: row.id, goalId: goal.id };
});
