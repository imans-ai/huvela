/**
 * The Legal Entities the structure group refers to (a restriction on a unit, Job or Cost Centre),
 * read through the `structure` kernel module, which owns them. Internal to the group.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type LegalEntityView, getLegalEntity, listLegalEntities } from '../../../kernel/structure';
import { refuse } from './kinds';

/** A Legal Entity's facts the structure needs: its name and the pack that serves it. */
export interface EntityFacts {
  readonly id: Id;
  readonly name: string;
  readonly country: string;
  readonly pack: string;
}

const facts = (entity: LegalEntityView): EntityFacts => ({ id: entity.id, name: entity.displayName, country: entity.country, pack: entity.pack });

/** Every Legal Entity of the Organization, in use or not, by id. */
export async function entitiesById(ctx: OperationContext): Promise<Map<Id, EntityFacts>> {
  const entities = await listLegalEntities(ctx, { includeInactive: true });
  return new Map(entities.map(entity => [entity.id, facts(entity)]));
}

/** A restriction given in a command: the Legal Entity must exist; refused on `field` otherwise. */
export async function checkedEntity(ctx: OperationContext, id: Id | null | undefined, field = 'legalEntityId'): Promise<EntityFacts | null> {
  if (!id) return null;
  try {
    return facts(await getLegalEntity(ctx, { id }));
  }
  catch {
    throw refuse('invalid_input', 'legal_entity_unknown', [field]);
  }
}
