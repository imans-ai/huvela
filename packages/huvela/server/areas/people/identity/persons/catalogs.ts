/**
 * The Catalog Kinds the civil identity needs: marital status, declared here with the `generic`
 * pack's table (`people.marital-status`), and the education level, which the catalog module
 * declares under the same key with the `br` and `generic` tables (`people.education_level`).
 */
import { defineCatalogKind } from '../../../../kernel/catalog';

export const maritalStatus = defineCatalogKind({
  key: 'people.marital_status',
  labelKey: 'huvela.people.identity_persons.catalogs.marital_status',
  dataset: 'people.marital-status',
});
