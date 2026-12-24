import { catalogItems, defineCatalogKind } from '../../kernel/catalog';
import type { OperationContext } from '../../kernel/http';
import type { LocalDate } from '../../kernel/time';
import { refused } from './access';

export const criticality = defineCatalogKind({ key: 'succession.criticality_criterion', labelKey: 'huvela.succession.catalog.criticality' });
export const readiness = defineCatalogKind({ key: 'succession.readiness', labelKey: 'huvela.succession.catalog.readiness' });
export const exitReasons = defineCatalogKind({ key: 'succession.exit_risk_reason', labelKey: 'huvela.succession.catalog.reasons' });
export const criteriaCodes = ['impact', 'hard_to_replace', 'vacancy_risk', 'named_to_authority', 'single_holder_of_knowledge'];
export const readinessCodes = ['ready_now', 'ready_1_2_years', 'ready_3_plus_years'];
export const reasonCodes = ['growth', 'pay', 'manager_relationship', 'workload', 'external_offer', 'relocation', 'other'];

export async function checkCatalog(ctx: OperationContext, kind: string, codes: readonly string[], on: LocalDate) {
  const items = (await catalogItems(ctx, { kind, on })).items;
  if (new Set(codes).size !== codes.length || codes.some(code => !items.some(item => item.code === code))) throw refused('catalog_item_unavailable');
}
