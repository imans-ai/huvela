/**
 * Extensible Entities: the kinds of record an area lets an Organization add Custom Fields to. The
 * area declares, once, how a record is found and whom it is about, and which capabilities read,
 * change and export its data; registered from its composition file.
 */
import type { PermissionCode } from '@imans/app-kit';
import { HuvelaError } from '../errors';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import { people } from '../people-port';

/** Whom a record is about, for the access module: its Person, and its relationship and Legal Entity when it has them. */
export interface RecordAnchors {
  readonly personId: Id | null;
  readonly relationshipId: Id | null;
  readonly legalEntityId: Id | null;
}

export interface CustomFieldEntity {
  /** `<module>.<name>` (`people.person`). */
  readonly key: string;
  /** Copy key of the entity's name. */
  readonly labelKey: string;
  /** The capabilities under which the entity's data is read, changed and exported (`huvela.people.view`...). */
  readonly capabilities: { readonly read: PermissionCode; readonly write: PermissionCode; readonly export: PermissionCode };
  /** Whom a record is about, or `null` when no such record exists in the Organization. */
  readonly anchors: (ctx: OperationContext, recordId: Id) => Promise<RecordAnchors | null>;
  /** An example declaration: the area that owns the records registers its own under the key. */
  readonly example: boolean;
}

const ENTITY_KEY = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/;

/** Declares an Extensible Entity. */
export function defineCustomFieldEntity(definition: Omit<CustomFieldEntity, 'example'> & { example?: boolean }): CustomFieldEntity {
  if (!ENTITY_KEY.test(definition.key)) throw new TypeError(`An Extensible Entity is named <module>.<name>, not "${definition.key}"`);
  return Object.freeze({ ...definition, capabilities: Object.freeze({ ...definition.capabilities }), example: definition.example ?? false });
}

const entities = new Map<string, CustomFieldEntity>();

/**
 * Registers Extensible Entities, from the owning area's composition file. Registering the same
 * entity again does nothing; another with a taken key is refused. Returns the unregistration, for
 * tests.
 */
export function registerCustomFieldEntity(...entries: CustomFieldEntity[]): () => void {
  const added: CustomFieldEntity[] = [];
  for (const entity of entries) {
    const taken = entities.get(entity.key);
    if (taken === entity) continue;
    if (taken) {
      for (const item of added) entities.delete(item.key);
      throw new TypeError(`Extensible Entity ${entity.key} is registered twice`);
    }
    entities.set(entity.key, entity);
    added.push(entity);
  }
  return () => {
    for (const item of added) {
      if (entities.get(item.key) === item) entities.delete(item.key);
    }
  };
}

/** A registered entity, or a typed `not_found`. */
export function customFieldEntity(key: string): CustomFieldEntity {
  const found = entities.get(key);
  if (!found) {
    throw new HuvelaError('not_found', { i18nKey: 'huvela.custom_fields.errors.unknown_entity', params: { entity: key }, message: `custom-fields: no Extensible Entity ${key}` });
  }
  return found;
}

export function customFieldEntities(): readonly CustomFieldEntity[] {
  return [...entities.values()].sort((a, b) => a.key.localeCompare(b.key));
}

/**
 * The example entity: an Employment Relationship, found through the people port. No longer
 * registered here: the people area registers its own under the same key; this declaration names the
 * key for this module's demo and tests.
 */
export const relationshipEntity = defineCustomFieldEntity({
  key: 'people.relationship',
  labelKey: 'huvela.custom_fields.entities.relationship',
  capabilities: { read: 'huvela.people.view', write: 'huvela.people.manage', export: 'huvela.people.export' },
  example: true,
  async anchors(ctx, recordId) {
    const facts = await people(ctx).employment(ctx, { relationshipId: recordId });
    return facts ? { personId: facts.personId, relationshipId: facts.relationshipId, legalEntityId: facts.legalEntityId } : null;
  },
});
