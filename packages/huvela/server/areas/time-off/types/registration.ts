/**
 * What the `types` group registers at boot, from its composition file: the subject kind of a type
 * record and the Catalog Kind an Absence Type references.
 */
import { registerCatalogKind } from '../../../kernel/catalog';
import { subjectKinds } from '../../../kernel/ids';
import { absenceTypeKind } from './kinds';
import { absenceTypeCatalog } from './ports';

export function registerTimeOffTypes(): void {
  subjectKinds.register(absenceTypeKind, 'time-off');
  registerCatalogKind(absenceTypeCatalog);
}
