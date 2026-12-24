/**
 * Processing Registry declarations of the `people` area: every operation group's part, in group
 * order. Read by the composition root. A group with no such part is not listed.
 */
import { privacy as identityPersons } from './identity/persons/privacy';
import { privacy as identityPersonalData } from './identity/personal-data/privacy';
import { privacy as identityDependants } from './identity/dependants/privacy';
import { privacy as identityProtected } from './identity/protected/privacy';
import { privacy as identityLifecycle } from './identity/lifecycle/privacy';
import { privacy as relationshipsCore } from './relationships/core/privacy';
import { privacy as relationshipsExternal } from './relationships/external/privacy';
import { privacy as movementsEngine } from './movements/engine/privacy';
import { privacy as movementsBatches } from './movements/batches/privacy';
import { privacy as movementsReorganizations } from './movements/reorganizations/privacy';
import { privacy as management } from './management/privacy';
import { privacy as directory } from './directory/privacy';
import { privacy as requirementsDocuments } from './requirements/documents/privacy';
import { privacy as requirementsCompleteness } from './requirements/completeness/privacy';
import { privacy as spine } from './spine/privacy';

export const privacy = [
  ...identityPersons,
  ...identityPersonalData,
  ...identityDependants,
  ...identityProtected,
  ...identityLifecycle,
  ...relationshipsCore,
  ...relationshipsExternal,
  ...movementsEngine,
  ...movementsBatches,
  ...movementsReorganizations,
  ...management,
  ...directory,
  ...requirementsDocuments,
  ...requirementsCompleteness,
  ...spine,
] as const;
