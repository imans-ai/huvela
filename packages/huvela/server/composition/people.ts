/**
 * Composition registration of the `people` area: runs every operation group's registration
 * (`./people/<group>.ts`) once at boot, in group order. A group with no such part is not listed.
 */
import { register as identityPersons } from './people/identity/persons';
import { register as identityPersonalData } from './people/identity/personal-data';
import { register as identityDependants } from './people/identity/dependants';
import { register as identityProtected } from './people/identity/protected';
import { register as identityLifecycle } from './people/identity/lifecycle';
import { register as relationshipsCore } from './people/relationships/core';
import { register as relationshipsPlacement } from './people/relationships/placement';
import { register as relationshipsChains } from './people/relationships/chains';
import { register as relationshipsExternal } from './people/relationships/external';
import { register as relationshipsPositions } from './people/relationships/positions';
import { register as movementsEngine } from './people/movements/engine';
import { register as movementsHistory } from './people/movements/history';
import { register as movementsBatches } from './people/movements/batches';
import { register as movementsReorganizations } from './people/movements/reorganizations';
import { register as management } from './people/management';
import { register as directory } from './people/directory';
import { register as requirementsDocuments } from './people/requirements/documents';
import { register as requirementsCompleteness } from './people/requirements/completeness';
import { register as importSheets } from './people/import-sheets';
import { register as spine } from './people/spine';

const parts = [
  identityPersons,
  identityPersonalData,
  identityDependants,
  identityProtected,
  identityLifecycle,
  relationshipsCore,
  relationshipsPlacement,
  relationshipsChains,
  relationshipsExternal,
  relationshipsPositions,
  movementsEngine,
  movementsHistory,
  movementsBatches,
  movementsReorganizations,
  management,
  directory,
  requirementsDocuments,
  requirementsCompleteness,
  importSheets,
  spine,
] as const;

export function register(): void {
  for (const part of parts) part();
}
