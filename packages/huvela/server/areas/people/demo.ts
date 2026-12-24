/**
 * The `people` area's share of the shared demo story: one part per operation group with demo facts,
 * plus the Brazil pack's part, run in the fixed order below. The area's dependencies on other
 * modules' seeds are declared here once, for every part. Read by `server/demo/seeds.ts`.
 */
import type { DemoSeed } from '../../demo';
import { demo as identityPersons } from './identity/persons/demo';
import { demo as relationshipsCore } from './relationships/core/demo';
import { demo as relationshipsPlacement } from './relationships/placement/demo';
import { demo as management } from './management/demo';
import { demo as directory } from './directory/demo';
import { demo as movementsEngine } from './movements/engine/demo';
import { demo as movementsHistory } from './movements/history/demo';
import { demo as identityPersonalData } from './identity/personal-data/demo';
import { demo as identityDependants } from './identity/dependants/demo';
import { demo as identityProtected } from './identity/protected/demo';
import { demo as requirementsDocuments } from './requirements/documents/demo';
import { demo as requirementsCompleteness } from './requirements/completeness/demo';
import { demo as relationshipsChains } from './relationships/chains/demo';
import { demo as relationshipsExternal } from './relationships/external/demo';
import { demo as importSheets } from './import-sheets/demo';
import { demo as movementsBatches } from './movements/batches/demo';
import { demo as movementsReorganizations } from './movements/reorganizations/demo';
import { demo as relationshipsPositions } from './relationships/positions/demo';
import { demo as packBr } from './pack-br/demo';
import { demo as spine } from './spine/demo';

/**
 * A filled part: a `DemoSeed` without dependencies, which this file declares once for the area. It
 * adds its group's facts through entry points, with ids derived from story keys.
 */
type DemoPart = Omit<DemoSeed, 'dependsOn'>;

/** The order of the parts, written once. */
const parts: readonly (DemoPart | null)[] = [
  identityPersons,
  relationshipsCore,
  relationshipsPlacement,
  management,
  directory,
  movementsEngine,
  movementsHistory,
  identityPersonalData,
  identityDependants,
  identityProtected,
  requirementsDocuments,
  requirementsCompleteness,
  relationshipsChains,
  relationshipsExternal,
  importSheets,
  movementsBatches,
  movementsReorganizations,
  relationshipsPositions,
  packBr,
  spine,
];

const areaSeed: DemoSeed = {
  dependsOn: ['structure', 'rules', 'catalog', 'documents', 'approvals', 'access', 'custom-fields', 'import', 'org'],
  async seed(ctx, story) {
    for (const part of parts) await part?.seed(ctx, story);
  },
};

/** `null` while no part is filled, so that the runner has nothing of this area to order. */
export const demo: DemoSeed | null = parts.some(part => part !== null) ? areaSeed : null;
