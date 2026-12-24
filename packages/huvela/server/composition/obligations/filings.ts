/**
 * Composition registration of operation group `filings` of the `obligations` area: the Brazil
 * pack's `obligations.filings` port (Fact Notice builders, predecessors) and its layout dataset.
 * Run at boot by `server/composition/obligations.ts`.
 */
import { registerDataset, registerPortImplementation } from '../../kernel/country';
import { registerCapability } from '../../kernel/access';
import { subjectKinds } from '../../kernel/ids';
import { FILINGS_APPROVE, externalFilingKind, filingPackageKind, filingRequirementKind } from '../../areas/obligations';
import { brLayoutDataset, brObligationFilings } from '../../packs/br/obligations';

export function register(): void {
  for (const kind of [filingRequirementKind, filingPackageKind, externalFilingKind]) subjectKinds.register(kind, 'obligations');
  registerCapability(FILINGS_APPROVE, { owner: 'obligations', self: 'none', manager: 'none' });
  registerDataset(brLayoutDataset);
  registerPortImplementation(brObligationFilings);
}
