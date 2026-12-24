/** What the `capture` group registers at boot, from its composition part. */
import { subjectKinds } from '../../../kernel/ids';
import { captureEvidenceKind, punchPolicyKind } from './kinds';

export function registerCapture(): void {
  subjectKinds.register(punchPolicyKind, 'timeclock');
  subjectKinds.register(captureEvidenceKind, 'timeclock');
}
