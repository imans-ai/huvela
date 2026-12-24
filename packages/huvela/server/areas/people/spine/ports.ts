/**
 * Ports declared by operation group `spine` of the `people` area. Re-exported by the area's
 * `ports.ts`, the file Country Packs import.
 *
 * - `people.separationClass`: the pack's mapping of a termination's
 *   official motive to the closed Separation Class. The pack reads the motive it is given, or the
 *   one its own rules give the termination's reason code, on the last day worked; it answers `null`
 *   when it maps neither, and the spine then reads the offboarding Modality, else `unknown`. Not
 *   statutory: a pack without it (the `generic` one maps nothing) leaves the Modality to decide.
 */
import { definePort } from '../../../kernel/country';
import type { LocalDate } from '../../../kernel/time';
import type { SeparationClass } from './domain/spine';

export { SEPARATION_CLASSES } from './domain/spine';
export type { SeparationClass } from './domain/spine';

export interface SeparationInput {
  /** The code of the termination's reason (the `people.movement_reason` Catalog), or an imported end reason. */
  readonly reasonCode: string | null;
  /** The official motive, when the termination records one. */
  readonly motive?: string | null;
  /** The last day worked: the date the motive is read on. */
  readonly lastDay: LocalDate;
}

export interface SeparationAnswer {
  /** The official motive the class comes from. */
  readonly motive: string;
  readonly separationClass: SeparationClass;
}

export interface SeparationClassPort {
  /** The class of the official motive of a termination, or `null` when the pack maps none. */
  classify(input: SeparationInput): SeparationAnswer | null;
}

export const peopleSeparationClassPort = definePort<SeparationClassPort>({
  name: 'people.separationClass',
  statutory: false,
  labelKey: 'huvela.people.spine.ports.separation_class',
});
