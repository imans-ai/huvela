/**
 * Whom an announcement reaches on a date: the people its Audience matches (or, without one,
 * everyone with a relationship in force), split into those its Space admits, who are addressed, and
 * those it does not (the agency's external workers at a plant, outside the Company Space). The same
 * split the visibility rule makes, for `checkPublication` and the notification's recipients.
 */
import { snapshotAudience } from '../../../kernel/audience';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type RelationshipFacts, relationshipFacts } from '../../../kernel/people-port';
import { getLegalEntity } from '../../../kernel/structure';
import type { LocalDate } from '../../../kernel/time';
import { spaceOpen } from './domain/visibility';
import type { SpaceRow } from './visibility';

export interface Reach {
  /** The Persons addressed, in a stable order. */
  readonly addressed: readonly Id[];
  /** How many people the Audience reaches whom the Space does not admit. */
  readonly outsideSpace: number;
  /** The countries of the Legal Entities the addressed people work for. */
  readonly countries: number;
}

export async function reachOf(ctx: OperationContext, input: { readonly space: SpaceRow; readonly audienceVersionId: Id | null; readonly on: LocalDate }): Promise<Reach> {
  const { on } = input;
  const facts: readonly RelationshipFacts[] = input.audienceVersionId
    ? await relationshipFacts(ctx, { on, personIds: await snapshotAudience(ctx, { version: input.audienceVersionId, on }) })
    : await relationshipFacts(ctx, { on, predicates: [] });
  const byPerson = new Map<Id, RelationshipFacts[]>();
  for (const item of facts) byPerson.set(item.personId, [...(byPerson.get(item.personId) ?? []), item]);
  const members = input.space.kind !== 'company' && input.space.audienceVersionId
    ? new Set(await snapshotAudience(ctx, { version: input.space.audienceVersionId, on }))
    : null;
  const addressed: Id[] = [];
  const legalEntities = new Set<Id>();
  let outsideSpace = 0;
  for (const [personId, rows] of [...byPerson.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const kinds = [...new Set(rows.map(row => row.kind))];
    const admitted = spaceOpen({ stage: 'worker', kinds }, { kind: input.space.kind, member: members?.has(personId) ?? false }) === null;
    if (!admitted) {
      outsideSpace += 1;
      continue;
    }
    addressed.push(personId);
    for (const row of rows) legalEntities.add(row.legalEntityId);
  }
  const countries = new Set<string>();
  for (const id of legalEntities) countries.add((await getLegalEntity(ctx, { id })).country);
  return { addressed, outsideSpace, countries: countries.size };
}
