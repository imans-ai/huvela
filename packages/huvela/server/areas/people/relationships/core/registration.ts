/**
 * What the group registers at boot, called from its composition file: its subject kinds, its two
 * fact groups, the relationship rows of the Person reach, the Employment tab's rule, the people
 * list's filters, worklists and columns, its People settings keys, the Movement reason Catalog
 * Kind, the Employment Relationship as an entity extensible by Custom Fields (taking over the
 * custom-fields module's example under the same key), the due-work handlers, the capabilities
 * the self rule reads, HR's headcount Home card and the employment Merge Fields of `documents`.
 */
import { and, eq } from 'drizzle-orm';
import { registerCatalogKind } from '../../../../kernel/catalog';
import { defineCustomFieldEntity, registerCustomFieldEntity } from '../../../../kernel/custom-fields';
import { registerMergeField } from '../../../../kernel/documents';
import { HuvelaError } from '../../../../kernel/errors';
import { subjectKinds } from '../../../../kernel/ids';
import { registerHomeCard } from '../../../../kernel/nav';
import { people } from '../../../../kernel/people-port';
import { registerWorkHandler } from '../../../../kernel/scheduler';
import { type RecordTabRule, registerPeopleListColumn, registerPeopleListFilter, registerPeopleListWorklist, registerPeopleSetting, registerPersonReach, registerRecordTabRule } from '../../identity/persons/ports';
import { relationshipReach } from './access';
import { movementReason } from './catalogs';
import { contractTermsGroup, statusGroup } from './fact-groups';
import { headcountTrendCard } from './home';
import { movementKind, relationshipKind } from './kinds';
import { employmentMergeFields } from './merge-fields';
import { legalEntityColumn, legalEntityFilter, statusColumn, statusFilter, termsEnding, unconfirmedStarts } from './list';
import { registerFactGroup } from './ports';
import { peopleRelationship } from './schema';
import { registrationFormatsSetting, termEndingLeadDaysSetting } from './settings';
import { onStartUnconfirmed, onTermEnding, startUnconfirmedWork, termEndingWork } from './work';

/** The Employment tab of the Person Record. */
export const EMPLOYMENT_TAB = 'relationships-core.employment';

/**
 * An Employment Relationship, as an Extensible Entity: Custom Fields about one contract. Its
 * anchors come from the relationship row; a relationship this area does not hold (the
 * development cast, a test's fake) is still found through the people port.
 */
export const relationshipEntity = defineCustomFieldEntity({
  key: 'people.relationship',
  labelKey: 'huvela.people.relationships_core.entity',
  capabilities: { read: 'huvela.people.view', write: 'huvela.people.manage', export: 'huvela.people.export' },
  async anchors(ctx, recordId) {
    const [row] = await ctx.tx.select({ personId: peopleRelationship.personId, legalEntityId: peopleRelationship.legalEntityId }).from(peopleRelationship)
      .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.id, recordId)))
      .limit(1);
    if (row) return { personId: row.personId, relationshipId: recordId, legalEntityId: row.legalEntityId };
    try {
      const facts = await people(ctx).employment(ctx, { relationshipId: recordId });
      return facts ? { personId: facts.personId, relationshipId: facts.relationshipId, legalEntityId: facts.legalEntityId } : null;
    }
    catch (error) {
      if (error instanceof HuvelaError && error.code === 'unsupported') return null;
      throw error;
    }
  },
});

const employmentTab: RecordTabRule = {
  id: EMPLOYMENT_TAB,
  visible: (_ctx, viewer) => viewer.classes.includes('employment') || viewer.can('huvela.people.manage'),
};

export function registerRelationshipsCore(): void {
  subjectKinds.register(relationshipKind, 'people');
  subjectKinds.register(movementKind, 'people');
  registerFactGroup(statusGroup);
  registerFactGroup(contractTermsGroup);
  registerPersonReach(relationshipReach);
  registerRecordTabRule(employmentTab);
  registerPeopleListFilter(statusFilter);
  registerPeopleListFilter(legalEntityFilter);
  registerPeopleListWorklist(unconfirmedStarts);
  registerPeopleListWorklist(termsEnding);
  registerPeopleListColumn(statusColumn);
  registerPeopleListColumn(legalEntityColumn);
  registerPeopleSetting(registrationFormatsSetting);
  registerPeopleSetting(termEndingLeadDaysSetting);
  registerCatalogKind(movementReason);
  registerCustomFieldEntity(relationshipEntity);
  registerWorkHandler(startUnconfirmedWork, onStartUnconfirmed);
  registerWorkHandler(termEndingWork, onTermEnding);
  registerHomeCard(headcountTrendCard);
  registerMergeField(...employmentMergeFields);
}
