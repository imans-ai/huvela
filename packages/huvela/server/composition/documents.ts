/**
 * Composition registration of the `documents` kernel module: its subject kinds, the document-type
 * Catalog Kind, the Notification types of a Document Request and an Acceptance Request, Document as
 * an Extensible Entity, its capabilities' derived rules, the built-in Merge Fields, and the `br`
 * pack's minimum Acceptance Levels (`documents.acceptanceLevels`; the `generic` pack raises
 * nothing). No Signature Provider is registered. Run once at boot by the composition
 * root.
 */
import { registerPortImplementation } from '../kernel/country';
import { registerDocuments } from '../kernel/documents';
import { brAcceptanceLevels } from '../packs/br/documents';

export function register(): void {
  registerDocuments();
  registerPortImplementation(brAcceptanceLevels);
}
