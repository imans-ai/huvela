/**
 * What operation group `updates` of the `goals` area registers at boot, called from its composition
 * file: the subject kind of Goal Updates. The notification types, the due work's handler, the
 * Involvement Rule `goals.handover` and the Home cards are registered by the composition file
 * itself, with the kernel functions that only composition files may call.
 */
import { subjectKinds } from '../../../kernel/ids';
import { goalUpdateKind } from './kinds';

export function registerUpdates(): void {
  subjectKinds.register(goalUpdateKind, 'goals');
}
