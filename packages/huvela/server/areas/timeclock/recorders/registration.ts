/** What the `recorders` group registers at boot, from its composition part. */
import { registerPort } from '../../../kernel/country';
import { subjectKinds } from '../../../kernel/ids';
import { recorderKind } from './kinds';
import { recorderPort } from './ports';

export function registerRecorders(): void {
  subjectKinds.register(recorderKind, 'timeclock');
  registerPort(recorderPort);
}
