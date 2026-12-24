/**
 * Operation group `filings` of the `obligations` area, client side: its composables and components,
 * re-exported by the area's client entry (`app/areas/obligations/index.ts`). Never imports
 * `server/`.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { useHuvelaQuery } from '../../../kernel/screens';
import type { ObligationRow } from '../register';

export {};

interface FilingRow extends ObligationRow {
  readonly filing: { readonly id: string; readonly preparation: string; readonly dispatch: string; readonly authority: string; readonly mark: string | null } | null;
}

interface FilingDetail extends FilingRow {
  readonly revisions: readonly { readonly id: string; readonly number: number; readonly builtAt: string; readonly fields: readonly { readonly field: string; readonly labelKey: string; readonly value: string | null }[] }[];
  readonly responses: readonly { readonly id: string; readonly outcome: string; readonly respondedOn: string }[];
}

const BASE = '/api/huvela/ui/obligations/filings';

export function useFilings() {
  return useHuvelaQuery<readonly FilingRow[]>(BASE, { query: { includeClosed: true }, isEmpty: rows => rows.length === 0 });
}

export function useFiling(id: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<FilingDetail>(() => `${BASE}/${toValue(id)}`);
}
