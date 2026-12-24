/**
 * What a Country Pack implements for the documents module (ADR 0005, ADR 0011). Packs import this
 * file and nothing else of the module.
 *
 * - `acceptanceLevelsPort` (`documents.acceptanceLevels`): the minimum Acceptance Level the
 *   country's law demands for a document type. The module raises a request's level to it and never
 *   lowers one. A pack that does not implement it raises nothing; the `generic` pack does not.
 */
import { definePort } from '../country';
import type { AcceptanceLevel } from './domain/acceptance';

export { ACCEPTANCE_LEVELS } from './domain/acceptance';
export type { AcceptanceLevel } from './domain/acceptance';

/** A document type's legal minimum, with where it comes from. */
export interface AcceptanceMinimum {
  readonly level: AcceptanceLevel;
  /** The law or rule it comes from. */
  readonly source: string;
  /** Not yet validated by a specialist. */
  readonly awaitingValidation: boolean;
}

export interface AcceptanceLevelsPort {
  /** The minimum level for a document type (a code of the document-type Catalog), or `null` when the law sets none. */
  minimumFor(typeCode: string): AcceptanceMinimum | null;
}

export const acceptanceLevelsPort = definePort<AcceptanceLevelsPort>({
  name: 'documents.acceptanceLevels',
  statutory: true,
  labelKey: 'huvela.acceptance.ports.levels',
});
