/**
 * What operation group `screens` of the `intranet` area registers at boot, called from
 * `server/composition/intranet/screens.ts`: the subject kind of a Notice Screen's settings.
 */
import { subjectKinds } from '../../../kernel/ids';
import { noticeScreenKind } from './screens';

export function registerScreens(): void {
  subjectKinds.register(noticeScreenKind, 'intranet');
}
