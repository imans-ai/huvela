/**
 * Who the viewer is on an onboarding Journey: its subject (the newcomer), the subject's line
 * manager (on today or on the start date, since a pre-hire has a manager only from the start), the
 * buddy (the holder of the Journey Role `buddy`), or HR (the Journey capability and a Grant over
 * the relationship that carries the record's Data Class, asked of the access module).
 *
 * The subject and the buddy take part under `huvela.self.use`, the manager under `huvela.team.use`
 * (the Host Permissions every Role holds); HR under the Journey capabilities. A Journey Role is not
 * a rule of the access module, so the subject, the manager and the buddy are recognised here, as
 * the engine recognises a role holder, and each record says what each of them may do. Moving them
 * onto an Involvement Rule of the access module is left for later.
 */
import type { PermissionCode } from '@imans/app-kit';
import { and, eq, isNull } from 'drizzle-orm';
import { type DataClass, authorize, linkedPersonOf } from '../../../kernel/access';
import { HuvelaError } from '../../../kernel/errors';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import type { LocalDate } from '../../../kernel/time';
import { primaryReference } from '../engine/domain/model';
import type { JourneyRow } from '../engine/journeys';
import { SELF_USE, TEAM_USE, journeysToday } from '../engine/kinds';
import { journeysJourneyRole } from '../engine/schema';
import { BUDDY_ROLE } from './kinds';

export interface Standing {
  /** The viewer's Person, when linked. */
  readonly personId: Id | null;
  readonly subject: boolean;
  readonly manager: boolean;
  readonly buddy: boolean;
  /** HR with the capability asked and a Grant reaching the relationship with the class asked. */
  readonly hr: boolean;
}

/** The anchors of a record about one relationship, as the access module reads them. */
export const subjectOf = (row: { personId: Id; relationshipId: Id; legalEntityId: Id }) => ({
  personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId,
});

/** Whether a Person is the line manager of a relationship on one of the days. */
export async function managesOn(ctx: OperationContext, input: { personId: Id; relationshipId: Id; days: readonly LocalDate[] }): Promise<boolean> {
  for (const on of new Set(input.days)) {
    const manager = await people(ctx).managerOf(ctx, { relationshipId: input.relationshipId, on });
    if (!manager.relationshipId) continue;
    const employment = await people(ctx).employment(ctx, { relationshipId: manager.relationshipId });
    if (employment?.personId === input.personId) return true;
  }
  return false;
}

/** Whether HR's capability and Grant reach the relationship for the classes. */
export async function hrReaches(ctx: OperationContext, input: { capability: PermissionCode; subject: Parameters<typeof authorize>[1]['subject']; classes: readonly DataClass[] }): Promise<boolean> {
  if (!ctx.can(input.capability)) return false;
  try {
    await authorize(ctx, { capability: input.capability, subject: input.subject, classes: [...input.classes] });
    return true;
  }
  catch (error) {
    if (error instanceof HuvelaError && (error.code === 'no_access' || error.code === 'no_permission')) return false;
    throw error;
  }
}

/** The viewer's standing on a Journey, HR's asked under `capability` with `classes`. */
export async function standingOn(ctx: OperationContext, row: JourneyRow, hr: { capability: PermissionCode; classes: readonly DataClass[] }): Promise<Standing> {
  const personId = await linkedPersonOf(ctx);
  const self = personId !== null && ctx.can(SELF_USE);
  const subject = self && personId === row.personId;
  const days = [journeysToday(ctx), row.referenceDates[primaryReference(row.kind)]].filter((value): value is LocalDate => value !== undefined);
  const manager = personId !== null && personId !== row.personId && ctx.can(TEAM_USE) && await managesOn(ctx, { personId, relationshipId: row.relationshipId, days });
  let buddy = false;
  if (self && !subject && !manager) {
    const [held] = await ctx.tx.select({ id: journeysJourneyRole.id }).from(journeysJourneyRole)
      .where(and(
        eq(journeysJourneyRole.organizationId, ctx.organization.id),
        eq(journeysJourneyRole.journeyId, row.id),
        eq(journeysJourneyRole.role, BUDDY_ROLE),
        eq(journeysJourneyRole.holderPersonId, personId!),
        isNull(journeysJourneyRole.endedAt),
      ));
    buddy = held !== undefined;
  }
  const reaches = await hrReaches(ctx, { capability: hr.capability, subject: subjectOf(row), classes: hr.classes });
  return { personId, subject, manager, buddy, hr: reaches };
}

/** The Person who holds the buddy role on a Journey now, if any. */
export async function buddyOf(ctx: OperationContext, journeyId: Id): Promise<Id | null> {
  const [held] = await ctx.tx.select({ personId: journeysJourneyRole.holderPersonId }).from(journeysJourneyRole)
    .where(and(eq(journeysJourneyRole.organizationId, ctx.organization.id), eq(journeysJourneyRole.journeyId, journeyId), eq(journeysJourneyRole.role, BUDDY_ROLE), isNull(journeysJourneyRole.endedAt)));
  return held?.personId ?? null;
}
