/**
 * What operation group `cycles` of the `goals` area registers at boot, called from its composition
 * file: the subject kind of its records.
 */
import { subjectKinds } from '../../../kernel/ids';
import { goalCycleKind } from './kinds';
import { goalSettingsKind } from './settings';

export function registerCycles(): void {
  subjectKinds.register(goalCycleKind, 'goals');
  subjectKinds.register(goalSettingsKind, 'goals');
}
