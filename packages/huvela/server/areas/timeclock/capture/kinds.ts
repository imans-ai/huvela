/** Subject kinds of the `capture` group, registered from its composition part. */
import { defineSubjectKind } from '../../../kernel/ids';

export const punchPolicyKind = defineSubjectKind('timeclock_punch_policy');
export const captureEvidenceKind = defineSubjectKind('timeclock_capture_evidence');
