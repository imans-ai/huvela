/**
 * Operation group `providers` of the `benefits` area, client side: its composables and components,
 * re-exported by the area's client entry (`app/areas/benefits/index.ts`). Never imports `server/`.
 */
import type { Ref } from 'vue';
import { useHuvelaQuery } from '../../../kernel/screens';

export { default as InvoiceIntake } from './InvoiceIntake.vue';

export function useInvoiceVariances(invoiceId: Ref<string>) {
  return useHuvelaQuery<{ id: string; kind?: string }[]>('/api/huvela/ui/benefits/invoice-variances', {
    query: () => invoiceId.value ? { invoiceId: invoiceId.value } : undefined,
    isEmpty: rows => rows.length === 0,
  });
}
