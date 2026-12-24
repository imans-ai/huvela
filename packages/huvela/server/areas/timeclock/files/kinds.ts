/** Subject kinds of the `files` group, registered from its composition part. */
import { defineSubjectKind } from '../../../kernel/ids';

/** A raw file an external Recorder produced, kept as received. */
export const sourceFileKind = defineSubjectKind('timeclock_source_file');
