/**
 * The retention transitions of a Person's record after their relationships end (ADR 0011), recorded
 * in the `privacy` kernel's retention states. The stages and which activities move at each are pure
 * (`domain/stages.ts`); this file tells the Processing Registry, on the day each transition falls
 * due:
 *
 * - the day after the last day of the Person's last relationship: the profile, the emergency
 *   contacts and the Voluntary Self-identification leave ordinary use (`endPurpose`, anchored on
 *   the last day);
 * - after the operational window (an Organization setting, default 180 days), due work
 *   `people.restrictAfterEnd`: the personnel record and the records kept per Legal Entity, once
 *   nothing is left with that entity, and the Person's own data, once nothing is left anywhere;
 * - at cancellation of a relationship that never started: what the cancelled pre-hire left, at once;
 * - a rehire, a reinstatement or a cancelled termination resumes every restricted record of the
 *   Person (`resumePurpose`); a disposed record cannot come back.
 *
 * The same conditions are computed at read time (`ordinary-use.ts`, `recordStage`), so a stalled
 * tick never keeps a record in ordinary use; disposal at the end of retention is the privacy
 * kernel's (`proposeDisposal`, held by Legal Holds). In a context whose Processing Registry does
 * not declare an activity (a bare test), that activity is left alone.
 */
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { CommandContext, OperationContext } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { declarations, endPurpose, resumePurpose, retentionStateOf } from '../../../../kernel/privacy';
import { type DueWork, defineWorkKind, schedule } from '../../../../kernel/scheduler';
import { getLegalEntity } from '../../../../kernel/structure';
import { LocalDate } from '../../../../kernel/time';
import { peopleRelationship } from '../../relationships/core/schema';
import { personKind, personToday } from '../persons/kinds';
import { definePeopleSetting } from '../persons/ports';
import { settingValue } from '../persons/settings';
import { AFTER_WINDOW_PER_ENTITY, AFTER_WINDOW_PERSON, AT_END, DEFAULT_OPERATIONAL_WINDOW_DAYS, type StageRelationship, type StageView, stageOn } from './domain/stages';

/** How many days after the last day the rest of the record stays in ordinary HR use (a default listed for validation). */
export const operationalWindowSetting = definePeopleSetting<number>({
  id: 'identity-lifecycle.operational_window_days',
  labelKey: 'huvela.people.identity_lifecycle.settings.operational_window_days',
  schema: z.number().int().min(30).max(1095),
  defaultValue: DEFAULT_OPERATIONAL_WINDOW_DAYS,
});

export const restrictAfterEndWork = defineWorkKind('people.restrictAfterEnd', z.object({ personId: Id.schema, legalEntityId: Id.schema, lastDay: LocalDate.schema }));

/** The operational window in force for the Organization. */
export const operationalWindowDays = (ctx: OperationContext): Promise<number> => settingValue(ctx, operationalWindowSetting);

interface Held extends StageRelationship {
  readonly legalEntityId: Id;
}

/** Every relationship of a Person, as the stages read them. */
export async function relationshipsHeld(ctx: OperationContext, personId: Id): Promise<Held[]> {
  const rows = await ctx.tx.select({ legalEntityId: peopleRelationship.legalEntityId, recordState: peopleRelationship.recordState, end: peopleRelationship.endDate })
    .from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.personId, personId)));
  return rows.map(row => ({ legalEntityId: row.legalEntityId, recordState: row.recordState, end: row.end ?? null }));
}

/** Where a Person's record stands today, and with each Legal Entity they had a relationship with. */
export async function stagesOf(ctx: OperationContext, personId: Id): Promise<{ readonly person: StageView; readonly entities: ReadonlyMap<Id, StageView>; readonly windowDays: number }> {
  const held = await relationshipsHeld(ctx, personId);
  const windowDays = await operationalWindowDays(ctx);
  const today = personToday(ctx);
  const entities = new Map<Id, StageView>();
  for (const legalEntityId of new Set(held.map(item => item.legalEntityId))) entities.set(legalEntityId, stageOn(held.filter(item => item.legalEntityId === legalEntityId), today, windowDays));
  return { person: stageOn(held, today, windowDays), entities, windowDays };
}

const declared = (activity: string) => declarations().some(entry => entry.declaration.activity === activity);

/** Ends the purpose of each declared activity still active, anchored on the day it ended. */
async function endActivities(ctx: CommandContext, activities: readonly string[], record: { personId: Id; legalEntityId: Id; anchor: LocalDate }): Promise<void> {
  for (const activity of activities.filter(declared)) {
    const ref = { activity, legalEntityId: record.legalEntityId, personId: record.personId };
    if ((await retentionStateOf(ctx, ref)).state === 'active') await endPurpose(ctx, { ...ref, anchor: record.anchor });
  }
}

const restrictKey = (input: { personId: Id; legalEntityId: Id; lastDay: LocalDate }) => `restrict-after-end:${input.personId}:${input.legalEntityId}:${input.lastDay}`;

/**
 * After the last day of one of a Person's relationships with a Legal Entity has passed (the day
 * after it, or at once when it is recorded late): the record's first transition when nothing else
 * is left, and the due work for the end of the operational window. Called by the chains group's
 * end of a relationship and by the Opening State of an import.
 */
export async function afterRelationshipEnded(ctx: CommandContext, subject: { readonly personId: Id; readonly legalEntityId: Id }, lastDay: LocalDate): Promise<void> {
  const held = await relationshipsHeld(ctx, subject.personId);
  const windowDays = await operationalWindowDays(ctx);
  const from = LocalDate.addDays(lastDay, 1);
  const person = stageOn(held, from, windowDays);
  if (person.stage !== 'active') await endActivities(ctx, AT_END, { personId: subject.personId, legalEntityId: subject.legalEntityId, anchor: person.lastDay ?? lastDay });
  const entity = stageOn(held.filter(item => item.legalEntityId === subject.legalEntityId), from, windowDays);
  if (entity.stage === 'active' || entity.lastDay === null || entity.restrictedFrom === null) return;
  if (LocalDate.compare(entity.restrictedFrom, personToday(ctx)) <= 0) {
    await restrictIfDue(ctx, subject);
    return;
  }
  const legalEntity = await getLegalEntity(ctx, { id: subject.legalEntityId });
  const payload = { personId: subject.personId, legalEntityId: subject.legalEntityId, lastDay: entity.lastDay };
  await schedule(ctx, restrictAfterEndWork, {
    subject: { kind: personKind, id: subject.personId },
    key: restrictKey(payload),
    due: { date: entity.restrictedFrom, timeZone: legalEntity.timeZone },
    payload,
  });
}

/**
 * Restricts what the operational window protected, if it has run out today: the records kept for
 * the Legal Entity once nothing is in use with it, and the Person's own data once nothing is in use
 * anywhere, both anchored on the last day. Idempotent; a rehire in the meantime leaves it a no-op.
 */
export async function restrictIfDue(ctx: CommandContext, subject: { readonly personId: Id; readonly legalEntityId: Id }): Promise<void> {
  const { person, entities } = await stagesOf(ctx, subject.personId);
  const entity = entities.get(subject.legalEntityId);
  const anchorOf = (stage: StageView) => stage.lastDay ?? personToday(ctx);
  if (entity?.stage === 'restricted') await endActivities(ctx, AFTER_WINDOW_PER_ENTITY, { ...subject, anchor: anchorOf(entity) });
  if (person.stage === 'restricted') await endActivities(ctx, [...AT_END, ...AFTER_WINDOW_PERSON], { ...subject, anchor: anchorOf(person) });
}

/** The due work at the end of the operational window. */
export async function onRestrictAfterEnd(ctx: CommandContext, work: DueWork<{ personId: Id; legalEntityId: Id; lastDay: LocalDate }>): Promise<void> {
  await restrictIfDue(ctx, work.payload);
}

/**
 * After a relationship that never started is cancelled: what is left with the Legal Entity is
 * restricted at once, and the Person's own data too when nothing else is in use (a cancelled
 * pre-hire). Anchored on the day of the cancellation.
 */
export async function afterCancellation(ctx: CommandContext, subject: { readonly personId: Id; readonly legalEntityId: Id }): Promise<void> {
  const { person, entities } = await stagesOf(ctx, subject.personId);
  const anchor = personToday(ctx);
  if (entities.get(subject.legalEntityId)?.stage === 'restricted') await endActivities(ctx, AFTER_WINDOW_PER_ENTITY, { ...subject, anchor });
  if (person.stage === 'restricted') await endActivities(ctx, [...AT_END, ...AFTER_WINDOW_PERSON], { ...subject, anchor: person.lastDay ?? anchor });
}

/**
 * A rehire, a reinstatement or a cancelled termination: every retained-restricted record of the
 * Person becomes active again, those kept per Legal Entity only for the entity concerned. A
 * disposed record stays disposed.
 */
export async function reactivateRecord(ctx: CommandContext, subject: { readonly personId: Id; readonly legalEntityId: Id }): Promise<void> {
  const held = await relationshipsHeld(ctx, subject.personId);
  const entityIds = new Set<Id>([subject.legalEntityId, ...held.map(item => item.legalEntityId)]);
  const resume = async (activity: string, legalEntityId: Id) => {
    const ref = { activity, legalEntityId, personId: subject.personId };
    if ((await retentionStateOf(ctx, ref)).state === 'retained_restricted') await resumePurpose(ctx, ref);
  };
  for (const activity of AFTER_WINDOW_PER_ENTITY.filter(declared)) await resume(activity, subject.legalEntityId);
  for (const activity of [...AT_END, ...AFTER_WINDOW_PERSON].filter(declared)) {
    for (const legalEntityId of entityIds) await resume(activity, legalEntityId);
  }
}
