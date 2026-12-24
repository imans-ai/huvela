import type { CatalogKindDetail } from '../../kernel/catalog';
import { useHuvelaQuery } from '../../kernel/screens';

export function useSuccessionSettings() {
  return useHuvelaQuery<{ readiness: CatalogKindDetail; reviewPeriods: Record<'plan' | 'nomination' | 'exitRisk', number> }>('/api/huvela/ui/succession/settings');
}
