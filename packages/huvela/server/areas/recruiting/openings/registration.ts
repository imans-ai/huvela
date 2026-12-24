/**
 * What the openings group registers at boot, from its composition file: the subject kind of an
 * Opening, how the derived rules reach its capabilities, and the SQL of the hiring team's
 * memberships that the `recruiting.hiring_team` Involvement Rule reads (ADR 0174).
 */
import { type SQL, sql } from 'drizzle-orm';
import { registerCapability } from '../../../kernel/access';
import type { OperationContext } from '../../../kernel/http';
import { type Id, subjectKinds } from '../../../kernel/ids';
import { CANDIDACY_REACH } from '../candidacies/kinds';
import { PARTICIPATE, RECRUITING_MANAGE } from '../configuration/kinds';
import { openingKind } from './kinds';
import { recruitingOpeningMember } from './schema';

/** The actor's hiring-team memberships: Opening, role, first day, first day after. */
export const hiringTeamMembers = (ctx: OperationContext, actorPersonId: Id): SQL => sql`select ${recruitingOpeningMember.openingId}, ${recruitingOpeningMember.role}, ${recruitingOpeningMember.validFrom}, ${recruitingOpeningMember.validTo}
  from ${recruitingOpeningMember}
  where ${recruitingOpeningMember.organizationId} = ${ctx.organization.id} and ${recruitingOpeningMember.personId} = ${actorPersonId}`;

export function registerOpenings(): void {
  subjectKinds.register(openingKind, 'recruiting');
  // Taking part in a selection is reached only through the team rule; running one needs a Grant.
  registerCapability(PARTICIPATE, { owner: 'recruiting', self: 'none', manager: 'none' });
  // Running selections reaches candidates through their Candidacies only, never employees (ADR 0071).
  registerCapability(RECRUITING_MANAGE, { owner: 'recruiting', self: 'none', manager: 'none', travelsVia: [CANDIDACY_REACH] });
}
