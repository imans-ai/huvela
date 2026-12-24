/** What the `files` group registers at boot, from its composition part: its subject kind and the import job. */
import { registerAppJobHandler } from '@imans/app-kit/server';
import { registerCapability } from '../../../kernel/access';
import { subjectKinds } from '../../../kernel/ids';
import { FILE_IMPORT_JOB, fileImportJob } from './imports';
import { sourceFileKind } from './kinds';

export function registerFiles(): void {
  registerCapability('huvela.timeclock.inspect', { owner: 'timeclock', self: 'none', manager: 'none' });
  subjectKinds.register(sourceFileKind, 'timeclock');
  registerAppJobHandler(FILE_IMPORT_JOB, fileImportJob());
}
