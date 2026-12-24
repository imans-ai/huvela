/**
 * The Access tab of the Person Record ("Pages and navigation": "who can see this person; HR"): who
 * reaches the Person today and why, where the record stands in its retention, and the merge
 * candidates a holder of `huvela.people.merge` may review.
 *
 * Who reaches the Person: the person themself when a Host User is linked to them, the line manager
 * of each relationship in force (and the Acting Manager standing in), and every Grant in force whose
 * population covers one of their relationships, with its profile, kind and end. It is a read for HR
 * (`huvela.people.manage` over the Person); it names users and profiles, never what they read.
 */
import { type GrantKind, grantsOver, linkedUserOf } from '../../../../kernel/access';
import { defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { type ManagerSource, people } from '../../../../kernel/people-port';
import type { Instant } from '../../../../kernel/time';
import { outsidePopulation } from '../persons/errors';
import { personToday } from '../persons/kinds';
import { displayNames } from '../persons/names';
import { findPerson } from '../persons/person-rows';
import { reachesPerson } from '../persons/reach';
import { type RecordStageView, recordStage } from './retained';

export interface AccessGrantRow {
  readonly grantId: Id;
  readonly userName: string;
  readonly profileLabelKey: string | null;
  readonly profileName: string | null;
  readonly kind: GrantKind;
  readonly endsAt: Instant | null;
}

export interface AccessManagerRow {
  readonly relationshipId: Id;
  readonly managerPersonId: Id | null;
  readonly managerName: string | null;
  readonly source: ManagerSource;
}

export interface PersonAccessView {
  readonly personId: Id;
  /** A Host User signs in as this Person, and so reads their own record. */
  readonly self: boolean;
  readonly managers: readonly AccessManagerRow[];
  readonly grants: readonly AccessGrantRow[];
  readonly stage: RecordStageView;
}

/** Who reaches a Person today, and where the record stands. The no-access state outside `huvela.people.manage`'s population. */
export const personAccess = defineQuery('people.personAccess', async (ctx, input: { personId: Id }): Promise<PersonAccessView> => {
  await findPerson(ctx, input.personId);
  if (!(await reachesPerson(ctx, 'huvela.people.manage', input.personId))) throw outsidePopulation();
  const on = personToday(ctx);
  const port = people(ctx);
  const relationships = await port.relationshipsOf(ctx, { personId: input.personId, on });
  const managers: { relationshipId: Id; managerRelationshipId: Id | null; source: ManagerSource }[] = [];
  for (const relationship of relationships) {
    const manager = await port.managerOf(ctx, { relationshipId: relationship.relationshipId, on });
    managers.push({ relationshipId: relationship.relationshipId, managerRelationshipId: manager.relationshipId, source: manager.source });
  }
  const managerPersons = new Map<Id, Id>();
  for (const item of managers) {
    if (!item.managerRelationshipId) continue;
    const facts = await port.employment(ctx, { relationshipId: item.managerRelationshipId });
    if (facts) managerPersons.set(item.managerRelationshipId, facts.personId);
  }
  const names = await displayNames(ctx, { personIds: [...managerPersons.values()], purpose: 'everyday' });
  const history = await port.relationshipHistory(ctx, { personId: input.personId });
  const grants = await grantsOver(ctx, { subjects: history.map(item => ({ legalEntityId: item.legalEntityId, relationshipId: item.relationshipId })) });
  return {
    personId: input.personId,
    self: (await linkedUserOf(ctx, input.personId)) !== null,
    managers: managers.map((item) => {
      const personId = item.managerRelationshipId ? managerPersons.get(item.managerRelationshipId) ?? null : null;
      return { relationshipId: item.relationshipId, managerPersonId: personId, managerName: personId ? names.get(personId) ?? null : null, source: item.source };
    }),
    grants: grants.map(grant => ({
      grantId: grant.grantId,
      userName: grant.userName ?? grant.userId,
      profileLabelKey: grant.profileLabelKey,
      profileName: grant.profileName,
      kind: grant.kind,
      endsAt: grant.endsAt,
    })),
    stage: await recordStage(ctx, { personId: input.personId }),
  };
});
