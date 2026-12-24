/** Subject kinds of the `journal` group, registered from its composition part. */
import { defineSubjectKind } from '../../../kernel/ids';

/** One record of a Recorder Journal (a punch or a Recorder event). */
export const journalEntryKind = defineSubjectKind('timeclock_journal_entry');
