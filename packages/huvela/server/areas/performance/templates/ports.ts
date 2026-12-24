/**
 * Ports declared by operation group `templates` of the `performance` area. Re-exported by the
 * area's `ports.ts`.
 *
 * - `performance.programmePresets` (pack port): the Review Programme
 *   presets a Country Pack ships, each an anchor with its parameters and stage offsets, and whether
 *   the programme's template must be answered by the manager alone. A preset is never on by itself:
 *   HR makes a programme from it, which starts as a draft. A preset decides nothing: a released
 *   review made from it is evidence a manager may cite elsewhere. A country without an
 *   implementation offers none.
 */
import { definePort } from '../../../kernel/country';
import type { ProgrammeAnchor, StageOffsets } from './domain/programme';

export { provideGoalsSource, registerGoalsSource } from './goals-source';
export type { GoalsSource } from './goals-source';
export type { GoalSnapshot } from './domain/goals';

export interface ProgrammePreset {
  /** snake_case, unique in the pack. */
  readonly code: string;
  readonly labelKey: string;
  readonly descriptionKey: string;
  readonly anchor: ProgrammeAnchor;
  readonly offsets: StageOffsets;
  /** The programme's template may have the `manager` Relation only. */
  readonly managerOnly: boolean;
}

export interface ProgrammePresetsPort {
  presets(): readonly ProgrammePreset[];
}

export const programmePresetsPort = definePort<ProgrammePresetsPort>({
  name: 'performance.programmePresets',
  statutory: false,
  labelKey: 'huvela.performance.ports.programme_presets',
});
