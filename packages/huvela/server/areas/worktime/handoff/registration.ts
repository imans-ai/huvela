/**
 * What the `handoff` group registers at boot, from its composition part: its subject kinds.
 * `huvela.time.export` stays Grant-only (no derived rule reaches it).
 */
import { subjectKinds } from '../../../kernel/ids';
import { exportProfileKind, handoffKind } from './kinds';

export function registerHandoff(): void {
  subjectKinds.register(handoffKind, 'worktime');
  subjectKinds.register(exportProfileKind, 'worktime');
}
