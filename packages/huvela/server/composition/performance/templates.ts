/**
 * Composition registration of operation group `templates` of the `performance` area: the subject
 * kind of a Review Programme and the `br` pack's Review Programme presets (the "Early-tenure
 * review", off by default and manager-only). Run at boot by `server/composition/performance.ts`, in
 * the group order.
 */
import { programmeKind } from '../../areas/performance';
import { registerPortImplementation } from '../../kernel/country';
import { subjectKinds } from '../../kernel/ids';
import { brProgrammePresets } from '../../packs/br/performance';
import { register as registerGoals } from './goals';

export function register(): void {
  registerGoals();
  subjectKinds.register(programmeKind, 'performance');
  registerPortImplementation(brProgrammePresets);
}
