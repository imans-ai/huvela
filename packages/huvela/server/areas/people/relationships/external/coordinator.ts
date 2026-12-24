/**
 * The Contract Coordinator (ADR 0014 item 4): the person inside the Organization who is the contact
 * for a contractor or an external worker. Recorded on the contract terms (`./contract-parties.ts`
 * checks it), never on a Reporting Line, so manager resolution, "My team", approval routes and the
 * access module's reporting-line population never see it: a coordinator gets no approval right, no
 * team and no population.
 *
 * What the coordinator does get is one narrow read: the contracts they coordinate today, with the
 * employment basics (who, which Legal Entity, kind, dates, External Party, service description)
 * and nothing else: no category, no Classification Review, no personal data. The access module has
 * no coordinator rule, so this read is answered here, for the viewer's own linked relationships
 * only; it returns no field of a sensitive class.
 */
import { and, eq, gt, gte, inArray, isNull, lte, or } from 'drizzle-orm';
import { accessContext } from '../../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { getLegalEntity } from '../../../../kernel/structure';
import type { LocalDate } from '../../../../kernel/time';
import { displayNames } from '../../identity/persons/names';
import { relationshipPopulation } from '../core/access';
import type { RelationshipKind } from '../core/domain/traits';
import { relationshipToday } from '../core/kinds';
import { peopleContractTerms, peopleRelationship } from '../core/schema';
import { contractTermsTimeline } from '../core/timelines';
import { isNonEmployeeKind } from './domain/guardrails';
import { partyNames } from './parties';

/** The kinds that may coordinate a contract: the employment kinds. */
const EMPLOYMENT_KINDS: RelationshipKind[] = ['employee', 'intern', 'officer'];

/** The current coordinator of each relationship on a date (`null`: none recorded). */
export async function coordinatorsOn(ctx: OperationContext, relationshipIds: readonly Id[], date: LocalDate): Promise<ReadonlyMap<Id, Id | null>> {
  if (relationshipIds.length === 0) return new Map();
  const readings = await contractTermsTimeline.atMany(ctx, { subjectIds: relationshipIds, date });
  const out = new Map<Id, Id | null>();
  for (const id of relationshipIds) {
    const reading = readings.get(id);
    out.set(id, reading?.state === 'known' ? (reading.value as { coordinatorRelationshipId: Id | null }).coordinatorRelationshipId ?? null : null);
  }
  return out;
}

/** Whether the viewer is today the Contract Coordinator of a relationship, through one of their own relationships. */
export async function viewerCoordinates(ctx: OperationContext, relationshipId: Id): Promise<boolean> {
  const viewer = await accessContext(ctx);
  if (viewer.relationshipIds.length === 0) return false;
  const coordinator = (await coordinatorsOn(ctx, [relationshipId], relationshipToday(ctx))).get(relationshipId) ?? null;
  return coordinator !== null && viewer.relationshipIds.includes(coordinator);
}

/** One contract the viewer coordinates, as they may read it. */
export interface CoordinatedContract {
  readonly relationshipId: Id;
  /** The everyday name. */
  readonly name: string | null;
  readonly kind: RelationshipKind;
  readonly legalEntity: { readonly id: Id; readonly name: string };
  readonly start: LocalDate;
  readonly end: LocalDate | null;
  readonly plannedEnd: LocalDate | null;
  readonly externalParty: { readonly id: Id; readonly name: string } | null;
  readonly serviceDescription: string | null;
  readonly workEmail: string | null;
}

export interface CoordinatedContractsView {
  readonly on: LocalDate;
  readonly contracts: readonly CoordinatedContract[];
}

/**
 * The contracts the viewer coordinates today, with their employment basics. Empty for a viewer
 * who coordinates nothing; never anything about another relationship.
 */
export const coordinatedContracts = defineQuery('people.coordinatedContracts', async (ctx): Promise<CoordinatedContractsView> => {
  const on = relationshipToday(ctx);
  const viewer = await accessContext(ctx);
  if (viewer.relationshipIds.length === 0) return { on, contracts: [] };
  const rows = await ctx.tx.select({
    id: peopleRelationship.id,
    personId: peopleRelationship.personId,
    legalEntityId: peopleRelationship.legalEntityId,
    kind: peopleRelationship.kind,
    start: peopleRelationship.startDate,
    end: peopleRelationship.endDate,
    workEmail: peopleRelationship.workEmail,
    plannedEnd: peopleContractTerms.plannedEnd,
    externalPartyId: peopleContractTerms.externalPartyId,
    serviceDescription: peopleContractTerms.serviceDescription,
  }).from(peopleContractTerms)
    .innerJoin(peopleRelationship, and(eq(peopleRelationship.organizationId, peopleContractTerms.organizationId), eq(peopleRelationship.id, peopleContractTerms.subjectId)))
    .where(and(
      eq(peopleContractTerms.organizationId, ctx.organization.id),
      inArray(peopleContractTerms.coordinatorRelationshipId, [...viewer.relationshipIds]),
      isNull(peopleContractTerms.supersededAt),
      lte(peopleContractTerms.validFrom, on),
      or(isNull(peopleContractTerms.validTo), gt(peopleContractTerms.validTo, on)),
      eq(peopleRelationship.recordState, 'confirmed'),
      or(isNull(peopleRelationship.endDate), gte(peopleRelationship.endDate, on)),
    ));
  const contracts = rows.filter(row => isNonEmployeeKind(row.kind));
  const names = await displayNames(ctx, { personIds: contracts.map(row => row.personId), purpose: 'everyday' }).catch(() => new Map<Id, string>());
  const parties = await partyNames(ctx, contracts.map(row => row.externalPartyId));
  const entities = new Map<Id, string>();
  for (const row of contracts) {
    if (!entities.has(row.legalEntityId)) entities.set(row.legalEntityId, (await getLegalEntity(ctx, { id: row.legalEntityId })).displayName);
  }
  return {
    on,
    contracts: contracts.map((row) => {
      const party = row.externalPartyId ? parties.get(row.externalPartyId) : undefined;
      return {
        relationshipId: row.id,
        name: names.get(row.personId) ?? null,
        kind: row.kind,
        legalEntity: { id: row.legalEntityId, name: entities.get(row.legalEntityId) ?? '' },
        start: row.start,
        end: row.end,
        plannedEnd: row.plannedEnd,
        externalParty: party && row.externalPartyId ? { id: row.externalPartyId, name: party.name } : null,
        serviceDescription: row.serviceDescription,
        workEmail: row.workEmail,
      };
    }),
  };
});

/** One relationship that may coordinate a contract, for the draft form's picker. */
export interface CoordinatorChoice {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly name: string;
}

const fold = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/**
 * The relationships of a Legal Entity that may be a Contract Coordinator on a date (default today):
 * confirmed, in force, of an employment kind, inside the viewer's population under
 * `huvela.people.manage`; matching the typed words when given; at most twenty, by name.
 */
export const coordinatorChoices = defineQuery('people.coordinatorChoices', async (ctx, input: { legalEntityId: Id; text?: string | null; on?: LocalDate | null }): Promise<CoordinatorChoice[]> => {
  const on = input.on ?? relationshipToday(ctx);
  const reached = await relationshipPopulation(ctx, 'huvela.people.manage');
  const rows = await ctx.tx.select({ id: peopleRelationship.id, personId: peopleRelationship.personId }).from(peopleRelationship)
    .where(and(
      eq(peopleRelationship.organizationId, ctx.organization.id),
      eq(peopleRelationship.legalEntityId, input.legalEntityId),
      eq(peopleRelationship.recordState, 'confirmed'),
      inArray(peopleRelationship.kind, EMPLOYMENT_KINDS),
      lte(peopleRelationship.startDate, on),
      or(isNull(peopleRelationship.endDate), gte(peopleRelationship.endDate, on)),
      reached,
    ))
    .limit(2000);
  const names = await displayNames(ctx, { personIds: rows.map(row => row.personId), purpose: 'everyday' });
  const words = fold(input.text ?? '').split(/\s+/).filter(word => word.length > 0);
  return rows
    .map(row => ({ relationshipId: row.id, personId: row.personId, name: names.get(row.personId) ?? '' }))
    .filter(choice => choice.name.length > 0 && words.every(word => fold(choice.name).includes(word)))
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, 20);
});
