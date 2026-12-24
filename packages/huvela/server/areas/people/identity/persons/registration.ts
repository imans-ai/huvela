/**
 * What the group registers at boot, called from its composition file: its subject kinds, how a
 * Person without a relationship is reached, the Overview and Personal tabs' rules, its People
 * settings keys, the marital status Catalog Kind and Person as an entity extensible by Custom
 * Fields.
 */
import { and, eq } from 'drizzle-orm';
import { registerCatalogKind } from '../../../../kernel/catalog';
import { defineCustomFieldEntity, registerCustomFieldEntity } from '../../../../kernel/custom-fields';
import { subjectKinds } from '../../../../kernel/ids';
import { maritalStatus } from './catalogs';
import { peopleSettingKind, personIdentifierKind, personKind } from './kinds';
import { OVERVIEW_TAB, PERSONAL_TAB } from './persons';
import { type RecordTabRule, registerPeopleSetting, registerPersonReach, registerRecordTabRule } from './ports';
import { personWithoutRelationship } from './reach';
import { peoplePerson } from './schema';
import { personCodeSetting, primarySchemeSetting } from './settings';

/** A Person, as an Extensible Entity: Custom Fields about the human, not one relationship. */
export const personEntity = defineCustomFieldEntity({
  key: 'people.person',
  labelKey: 'huvela.people.identity_persons.entity',
  capabilities: { read: 'huvela.people.view', write: 'huvela.people.manage', export: 'huvela.people.export' },
  async anchors(ctx, recordId) {
    const [row] = await ctx.tx.select({ id: peoplePerson.id }).from(peoplePerson)
      .where(and(eq(peoplePerson.organizationId, ctx.organization.id), eq(peoplePerson.id, recordId)))
      .limit(1);
    return row ? { personId: row.id, relationshipId: null, legalEntityId: null } : null;
  },
});

const overviewTab: RecordTabRule = { id: OVERVIEW_TAB, visible: () => true };
const personalTab: RecordTabRule = { id: PERSONAL_TAB, visible: (_ctx, viewer) => viewer.classes.includes('personal_identity') };

export function registerPersons(): void {
  subjectKinds.register(personKind, 'people');
  subjectKinds.register(personIdentifierKind, 'people');
  subjectKinds.register(peopleSettingKind, 'people');
  registerPersonReach(personWithoutRelationship);
  registerRecordTabRule(overviewTab);
  registerRecordTabRule(personalTab);
  registerPeopleSetting(personCodeSetting);
  registerPeopleSetting(primarySchemeSetting);
  registerCatalogKind(maritalStatus);
  registerCustomFieldEntity(personEntity);
}
