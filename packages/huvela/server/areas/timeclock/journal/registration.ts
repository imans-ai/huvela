/** What the `journal` group registers at boot, from its composition part. */
import { registerCapability } from '../../../kernel/access';
import { subjectKinds } from '../../../kernel/ids';
import { journalEntryKind } from './kinds';

export function registerJournal(): void {
  subjectKinds.register(journalEntryKind, 'timeclock');
  // A worker punches for themselves only; a manager never punches for a report.
  registerCapability('huvela.timeclock.punch', { owner: 'timeclock', self: 'write', manager: 'none' });
  registerCapability('huvela.timeclock.manage', { owner: 'timeclock', self: 'none', manager: 'none' });
}
