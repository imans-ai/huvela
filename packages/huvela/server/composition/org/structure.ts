/**
 * Composition registration of operation group `structure` of the `org` area: its subject kinds and
 * Catalog Kinds, the implementations of the `org.attributes` port (the `generic` pack's and the
 * `br` pack's with its CBO dataset), and the import sheets of job architecture (Job Families, Job
 * Levels and the architecture of existing Jobs). Run at boot by `server/composition/org.ts`, in the
 * group order.
 */
import { orgStructureSheets, registerOrgStructure } from '../../areas/org';
import { registerDataset, registerPortImplementation } from '../../kernel/country';
import { registerSheet } from '../../kernel/import';
import { brCbo, brOrgAttributes } from '../../packs/br/org';
import { genericOrgAttributes } from '../../packs/generic/org';

export function register(): void {
  registerOrgStructure();
  registerPortImplementation(genericOrgAttributes);
  registerPortImplementation(brOrgAttributes);
  registerDataset(brCbo);
  for (const sheet of orgStructureSheets) registerSheet(sheet);
}
