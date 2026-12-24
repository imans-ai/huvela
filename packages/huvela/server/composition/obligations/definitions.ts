/**
 * Composition registration of operation group `definitions` of the `obligations` area: the Brazil
 * pack's `obligations.definitions` port and its dataset. The `generic` pack implements no statutory
 * port: a country without a pack has only the Organization's own definitions. Run at boot by
 * `server/composition/obligations.ts`, in the group order.
 */
import { registerDataset, registerPortImplementation } from '../../kernel/country';
import { brObligationDefinitions, brObligationDefinitionsDataset } from '../../packs/br/obligations';

export function register(): void {
  registerDataset(brObligationDefinitionsDataset);
  registerPortImplementation(brObligationDefinitions);
}
