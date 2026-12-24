/**
 * Owner resolution: the closed vocabulary of owner rules turned into people when a Checklist starts,
 * through the people port, the access module and the participants the area named. The module reads
 * no people table.
 *
 * - Line manager at level n: `managerOf` on the anchor day (an Acting Manager counts inside the
 *   appointment; a Contract Coordinator or a Dotted-line Manager never does).
 * - Unit Head: the heads of the subject's units on the anchor day, never the subject.
 * - Holders of an Access Profile: users holding, now, a Grant of the profile that covers the subject
 *   (and carries the Data Class asked for).
 * - A named person, or the participants of a role.
 */
import { profileHolders } from '../access';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import { people } from '../people-port';
import type { LocalDate } from '../time';
import type { Owner, OwnerRule } from './domain/checklist';
import type { Participants } from './schema';

/** What owner rules are resolved against: the Checklist's subject, its participants and the day. */
export interface OwnerScope {
  readonly relationshipId: Id | null;
  readonly legalEntityId: Id | null;
  readonly participants: Participants;
  readonly on: LocalDate;
}

async function personOf(ctx: OperationContext, relationshipId: Id | null): Promise<Owner[]> {
  if (!relationshipId) return [];
  const facts = await people(ctx).employment(ctx, { relationshipId });
  return facts ? [{ personId: facts.personId, userId: null }] : [];
}

/** The people a rule resolves to. */
export async function ownersOf(ctx: OperationContext, rule: OwnerRule, scope: OwnerScope): Promise<Owner[]> {
  switch (rule.kind) {
    case 'line_manager': {
      if (!scope.relationshipId) return [];
      const manager = await people(ctx).managerOf(ctx, { relationshipId: scope.relationshipId, on: scope.on, level: rule.level });
      return personOf(ctx, manager.relationshipId);
    }
    case 'unit_head': {
      if (!scope.relationshipId) return [];
      const owners: Owner[] = [];
      for (const unitId of await people(ctx).unitsOf(ctx, { relationshipId: scope.relationshipId, on: scope.on })) {
        const head = await people(ctx).unitHead(ctx, { unitId, on: scope.on });
        if (head && head !== scope.relationshipId) owners.push(...await personOf(ctx, head));
      }
      return owners;
    }
    case 'profile_holders': {
      if (!scope.legalEntityId) return [];
      const holders = await profileHolders(ctx, {
        profile: rule.profile,
        subjects: [{ legalEntityId: scope.legalEntityId, relationshipId: scope.relationshipId }],
        dataClass: rule.dataClass ?? null,
      });
      return holders.map(holder => ({ personId: holder.personId, userId: holder.userId }));
    }
    case 'person':
      return [{ personId: rule.personId, userId: null }];
    case 'participant':
      return [...(scope.participants[rule.role] ?? [])];
  }
}

/** A stable key of a rule, so each distinct rule is resolved once per Checklist. */
export const ruleKey = (rule: OwnerRule): string => JSON.stringify(rule, Object.keys(rule).sort());
