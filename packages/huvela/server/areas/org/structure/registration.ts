/**
 * What the `structure` group registers at boot, called from its composition part: the subject kinds
 * of its records, the Catalog Kinds of unit types, of a job description's education levels and of
 * Company Values. The packs' `org.attributes` implementations and the import sheets are registered
 * by the composition part itself, which may import packs and the `import` kernel's registration.
 */
import { registerCatalogKind } from '../../../kernel/catalog';
import { subjectKinds } from '../../../kernel/ids';
import { orgJobFamilyKind, orgJobLevelKind } from './job-architecture';
import { companyValue, jobEducationLevel, orgCostCentreKind, orgJobKind, orgUnitKind, unitType } from './kinds';
import { orgSettingKind } from './settings';

export function registerOrgStructure(): void {
  for (const kind of [orgUnitKind, orgJobKind, orgCostCentreKind, orgSettingKind, orgJobFamilyKind, orgJobLevelKind]) subjectKinds.register(kind, 'org');
  registerCatalogKind(unitType);
  registerCatalogKind(jobEducationLevel);
  registerCatalogKind(companyValue);
}
