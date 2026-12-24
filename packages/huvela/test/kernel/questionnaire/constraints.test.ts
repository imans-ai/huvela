/**
 * What the database itself refuses about questionnaire rows, whatever the code above it does: the
 * protocol of an anonymous collection, seats without a Person, one admission and one response per
 * revision, the means of an answer on behalf, and the item types.
 */
import { sql } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import type { AppDatabase } from '@imans/app-kit';
import { deterministicId } from '../../../server/kernel/ids';
import { testDatabase } from '../../support';

const ORGANIZATION = 'org-questionnaire-constraints';
const id = (key: string) => deterministicId('questionnaire-constraints', key);

const text = (en: string) => ({ 'pt-br': en, en, 'es': en });
const definition = { key: 'questionnaire.onboarding_check_in', title: text('Check-in'), items: [{ id: 'score', type: 'scale', text: text('Score'), scale: { min: 1, max: 5 } }] };

let db: AppDatabase;

const insertCollection = (key: string, mode: string, protocol: string | null, plan: string | null) => db.execute(sql`insert into huvela.collection
  (id, organization_id, version_id, identity_mode, protocol, release_plan, min_group_size, dimensions, state, answer_class, participation_class)
  values (${id(key)}, ${ORGANIZATION}, ${id('version')}, ${mode}, ${protocol}, ${plan}::jsonb, 5, '[]'::jsonb, 'open', 'employment', 'employment')`);

const insertItem = (key: string, type: string, position: number) => db.execute(sql`insert into huvela.questionnaire_item
  (id, organization_id, version_id, key, type, position, required, hidden)
  values (${id(key)}, ${ORGANIZATION}, ${id('version')}, ${key}, ${type}, ${position}, false, false)`);

const insertAdmission = (key: string) => db.execute(sql`insert into huvela.participation (id, organization_id, collection_id, person_id, state)
  values (${id(key)}, ${ORGANIZATION}, ${id('identified')}, ${id('employee')}, 'admitted')`);

const insertResponse = (key: string, revision: number, means: string | null, recordedBy: string | null) => db.execute(sql`insert into huvela.response
  (id, organization_id, collection_id, identity_mode, version_id, respondent_person_id, group_values, revision, on_behalf_means, on_behalf_recorded_by)
  values (${id(key)}, ${ORGANIZATION}, ${id('identified')}, 'identified', ${id('version')}, ${id('employee')}, '{}'::jsonb, ${revision}, ${means}, ${recordedBy})`);

beforeAll(async () => {
  ({ db } = await testDatabase());
  await db.execute(sql`insert into huvela.questionnaire (id, organization_id, key) values (${id('questionnaire')}, ${ORGANIZATION}, 'questionnaire.onboarding_check_in')`);
  await db.execute(sql`insert into huvela.questionnaire_version (id, organization_id, questionnaire_id, number, definition)
    values (${id('version')}, ${ORGANIZATION}, ${id('questionnaire')}, 1, ${JSON.stringify(definition)}::jsonb)`);
  await insertCollection('identified', 'identified', null, null);
});

describe('the questionnaire constraints', () => {
  it('refuse an anonymous collection without a protocol, a survey without a plan, and a protocol outside anonymity', async () => {
    await expect(insertCollection('no-protocol', 'anonymous', null, null)).rejects.toThrow();
    await expect(insertCollection('no-plan', 'anonymous', 'survey', null)).rejects.toThrow();
    await expect(insertCollection('plan-of-raters', 'anonymous', 'rater_group', '{}')).rejects.toThrow();
    await expect(insertCollection('identified-protocol', 'identified', 'rater_group', null)).rejects.toThrow();
    await expect(insertCollection('other-protocol', 'anonymous', 'pulse', null)).rejects.toThrow();
  });

  it('refuse a seat that names a Person', async () => {
    await insertCollection('survey', 'anonymous', 'survey', '{}');
    await expect(db.execute(sql`insert into huvela.participation (id, organization_id, collection_id, kind, person_id, state)
      values (${id('seat-with-person')}, ${ORGANIZATION}, ${id('survey')}, 'seat', ${id('person')}, 'admitted')`)).rejects.toThrow();
    await db.execute(sql`insert into huvela.participation (id, organization_id, collection_id, kind, person_id, seat_code_hash, state)
      values (${id('seat')}, ${ORGANIZATION}, ${id('survey')}, 'seat', null, 'hash', 'admitted')`);
  });

  it('keep one admission per collection and Respondent, and one response per revision', async () => {
    await insertAdmission('admission');
    await expect(insertAdmission('duplicate-admission')).rejects.toThrow();
    await insertResponse('response', 1, null, null);
    await expect(insertResponse('duplicate-response', 1, null, null)).rejects.toThrow();
  });

  it('refuse a means of recording outside the list, and a recorder without a means', async () => {
    await expect(insertResponse('fax', 2, 'fax', 'user-hr')).rejects.toThrow();
    await expect(insertResponse('half', 2, null, 'user-hr')).rejects.toThrow();
  });

  it('accept every item type and refuse one outside the list', async () => {
    const types = ['scale', 'date', 'number', 'yes_no', 'attachment', 'person', 'heading'];
    for (const [index, type] of types.entries()) await insertItem(`item_${type}`, type, index);
    await expect(insertItem('item_signature', 'signature', 10)).rejects.toThrow();
  });
});
