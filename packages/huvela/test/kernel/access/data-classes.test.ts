/**
 * The closed list of Data Classes in the database (ADR 0008): every
 * `data_class` column is checked against the list or a deliberate subset, so a stale migration
 * cannot silently reject a supported class or admit a class an area does not handle.
 */
import { describe, expect, it } from 'vitest';
import { APPOINTMENT_CLASSES, SERVICE_DATA_CLASSES } from '../../../server/areas/services';
import { DATA_CLASSES } from '../../../server/db/schema/columns';
import { openTestDatabase } from '../../support';

const subsets = new Map<string, readonly string[]>([
  ['services_service_version_data_class_check', SERVICE_DATA_CLASSES],
  ['services_request_data_class_check', SERVICE_DATA_CLASSES],
  ['services_request_attachment_data_class_check', SERVICE_DATA_CLASSES],
  ['services_appointment_data_class_check', APPOINTMENT_CLASSES],
]);

describe('the Data Class checks of the migrated database', () => {
  it('accept exactly the full list or the declared subset', async () => {
    const { pg } = await openTestDatabase();
    try {
      const { rows } = await pg.query<{ name: string; definition: string }>(
        `select conname as name, pg_get_constraintdef(oid) as definition from pg_constraint where conname like '%data_class_check'`,
      );
      expect(rows.map(row => row.name)).toEqual(expect.arrayContaining([
        'access_log_data_class_check', 'custom_field_data_class_check', 'document_data_class_check', 'document_request_data_class_check',
        'acceptance_data_class_check', 'acceptance_request_data_class_check', 'document_template_data_class_check',
        'people_document_type_policy_data_class_check', 'document_signer_data_class_check',
        'acceptance_on_behalf_data_class_check', ...subsets.keys(),
      ]));
      const mismatches = rows.flatMap((row) => {
        const classes = [...row.definition.matchAll(/'([^']+)'/g)].map(match => match[1]);
        const expected = subsets.get(row.name) ?? DATA_CLASSES;
        const missing = expected.filter(value => !classes.includes(value));
        const unexpected = classes.filter(value => !expected.includes(value));
        return missing.length || unexpected.length ? [{ constraint: row.name, missing, unexpected }] : [];
      });
      expect(mismatches).toEqual([]);
    }
    finally {
      await pg.close();
    }
  }, 60_000);
});
