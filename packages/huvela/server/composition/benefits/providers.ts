/**
 * Composition registration of operation group `providers` of the `benefits` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/benefits.ts`, in the group order.
 */
import { invoiceSheet, providerFileKind } from '../../areas/benefits';
import { subjectKinds } from '../../kernel/ids';
import { registerSheet } from '../../kernel/import';

export function register(): void {
  subjectKinds.register(providerFileKind, 'benefits');
  registerSheet(invoiceSheet);
}
