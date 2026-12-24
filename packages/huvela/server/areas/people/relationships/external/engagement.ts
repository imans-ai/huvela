/**
 * What the Employment tab's section about the parties of a contract reads: the External Party, an
 * intern's supervisor, the Contract Coordinator of a contractor or an external worker, and whether
 * the viewer may open its Classification Reviews. Through the access module with the relationship
 * as subject (`huvela.people.view`, the `employment` class); a relationship outside the viewer's
 * population is `not_found`, without a trace.
 */
import { and, eq } from 'drizzle-orm';
import { linkedPersonOf } from '../../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { displayNames } from '../../identity/persons/names';
import { readAboutRelationships } from '../core/access';
import type { RelationshipKind } from '../core/domain/traits';
import { relationshipToday } from '../core/kinds';
import { peopleRelationship } from '../core/schema';
import { contractTermsTimeline } from '../core/timelines';
import { viewerCoordinates } from './coordinator';
import { isNonEmployeeKind } from './domain/guardrails';
import type { ExternalPartyRole, ExternalPartyType } from './domain/parties';
import { notFound } from './errors';
import { partyNames } from './parties';
import { CLASSIFICATION_REVIEW_PERMISSION } from './reviews';

export interface EngagementView {
  readonly relationshipId: Id;
  readonly on: LocalDate;
  readonly kind: RelationshipKind;
  /** A contractor or an external worker: the guardrails apply. */
  readonly nonEmployee: boolean;
  readonly externalParty: { readonly id: Id; readonly name: string; readonly type: ExternalPartyType; readonly roles: readonly ExternalPartyRole[] } | null;
  readonly supervisor: { readonly id: Id; readonly name: string } | null;
  readonly coordinator: { readonly relationshipId: Id; readonly name: string | null } | null;
  readonly serviceDescription: string | null;
  /** Whether the viewer may open the relationship's Classification Reviews (their Permission; neither its coordinator nor its Person). */
  readonly mayReview: boolean;
}

interface Row {
  readonly id: Id;
  readonly personId?: Id;
  readonly kind?: RelationshipKind;
}

/** The parties of one relationship's contract on a date (default today). */
export const engagementOf = defineQuery('people.engagementOf', async (ctx, input: { relationshipId: Id; on?: LocalDate | null }): Promise<EngagementView> => {
  const on = input.on ? LocalDate.parse(input.on) : relationshipToday(ctx);
  const [row] = await readAboutRelationships<Row>(ctx, {
    capability: 'huvela.people.view',
    tables: peopleRelationship,
    query: ({ where, select }) => ctx.tx.select({ id: peopleRelationship.id, personId: peopleRelationship.personId, kind: peopleRelationship.kind, ...select }).from(peopleRelationship)
      .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.id, input.relationshipId), where))
      .limit(1) as unknown as Promise<Row[]>,
  });
  if (!row || row.kind === undefined) throw notFound('employment_relationship');
  const kind = row.kind;
  const reading = await contractTermsTimeline.at(ctx, { subjectId: row.id, date: on });
  const terms = reading.state === 'known'
    ? reading.value as { externalPartyId: Id | null; supervisorPartyId: Id | null; coordinatorRelationshipId: Id | null; serviceDescription: string | null }
    : null;
  const parties = await partyNames(ctx, [terms?.externalPartyId ?? null, terms?.supervisorPartyId ?? null]);
  const party = terms?.externalPartyId ? parties.get(terms.externalPartyId) : undefined;
  const supervisor = terms?.supervisorPartyId ? parties.get(terms.supervisorPartyId) : undefined;
  return {
    relationshipId: row.id,
    on,
    kind,
    nonEmployee: isNonEmployeeKind(kind),
    externalParty: party && terms?.externalPartyId ? { id: terms.externalPartyId, name: party.name, type: party.type, roles: party.roles } : null,
    supervisor: supervisor && terms?.supervisorPartyId ? { id: terms.supervisorPartyId, name: supervisor.name } : null,
    coordinator: terms?.coordinatorRelationshipId ? { relationshipId: terms.coordinatorRelationshipId, name: await coordinatorName(ctx, terms.coordinatorRelationshipId) } : null,
    serviceDescription: terms?.serviceDescription ?? null,
    mayReview: isNonEmployeeKind(kind) && ctx.can(CLASSIFICATION_REVIEW_PERMISSION) && (await linkedPersonOf(ctx)) !== row.personId && !(await viewerCoordinates(ctx, row.id)),
  };
});

/** The coordinator's everyday name: directory information, shown to whoever reads the contract. */
async function coordinatorName(ctx: OperationContext, relationshipId: Id): Promise<string | null> {
  const [coordinator] = await ctx.tx.select({ personId: peopleRelationship.personId }).from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.id, relationshipId)))
    .limit(1);
  if (!coordinator) return null;
  const names = await displayNames(ctx, { personIds: [coordinator.personId], purpose: 'everyday' }).catch(() => new Map<Id, string>());
  return names.get(coordinator.personId) ?? null;
}
