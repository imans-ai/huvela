/**
 * Ports declared by operation group `equipment` of the `safety` area (pack ports, ports other
 * modules implement, registries). Re-exported by the area's `ports.ts`.
 */
import { defineCatalogKind } from '../../../kernel/catalog';
import type { ItemDetails } from './model';

export const ppeEquipmentType = defineCatalogKind({ key: 'safety.equipment_type', labelKey: 'huvela.safety.ppe.type' });

/** Manual lookup is the default: unverified data never arrives as a valid certificate. */
export interface CertificateLookup {
  lookup(number: string): Promise<ItemDetails['certificate']>;
}
export const manualCertificateLookup: CertificateLookup = {
  async lookup() {
    return null;
  },
};
