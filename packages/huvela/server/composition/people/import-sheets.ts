/**
 * Composition registration of operation group `import-sheets` of the `people` area: its import
 * sheets with the `import` kernel. Run at boot by `server/composition/people.ts`, in the group
 * order. The groups that own an import target (External Parties, Dependants, contact and address,
 * Unit Heads) register it from their own composition files (`registerExternalPartyImport` and the
 * others in the area's `ports.ts`).
 */
import { registerPeopleImportSheets } from '../../areas/people';

export function register(): void {
  registerPeopleImportSheets();
}
