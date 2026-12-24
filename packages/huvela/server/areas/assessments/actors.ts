/**
 * Who the actor is for the `assessments` area: the Person they are linked to (a result is always
 * one's own), and the professional registration of that Person. Internal to the area.
 */
import { and, eq } from 'drizzle-orm';
import { linkedPersonOf } from '../../kernel/access';
import type { OperationContext } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { refuse } from './kinds';
import { assessmentsProfessional } from './schema';

export type ProfessionalRow = typeof assessmentsProfessional.$inferSelect;

/** The actor's Person; refused for a Host User linked to nobody, who has no results of their own. */
export async function viewerPerson(ctx: OperationContext): Promise<Id> {
  const personId = await linkedPersonOf(ctx);
  if (personId === null) throw refuse('no_access', 'not_linked');
  return personId;
}

/** The active professional registration of the actor's Person, or none. */
export async function activeProfessionalOf(ctx: OperationContext): Promise<ProfessionalRow | null> {
  const personId = await linkedPersonOf(ctx);
  if (personId === null) return null;
  const [row] = await ctx.tx.select().from(assessmentsProfessional)
    .where(and(
      eq(assessmentsProfessional.organizationId, ctx.organization.id),
      eq(assessmentsProfessional.personId, personId),
      eq(assessmentsProfessional.active, true),
    ));
  return row ?? null;
}
