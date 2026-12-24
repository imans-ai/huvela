/**
 * What the Collective Absence and Blackout Period parts register at boot, from the group's
 * composition file: the subject kinds, the Request Type and the notification type. No capability:
 * only a Grant of `huvela.time_off.program` applies a Collective Absence (no self or manager reach),
 * and Blackout Periods are Organization settings.
 */
import { registerRequestType } from '../../../../kernel/approvals';
import { subjectKinds } from '../../../../kernel/ids';
import { registerNotificationType } from '../../../../kernel/notifications';
import { collectiveAbsenceRequestType } from './collective';
import { blackoutKind, collectiveAbsenceKind } from './kinds';
import { collectiveAppliedType } from './notices';

export function registerCollectiveAbsences(): void {
  subjectKinds.register(collectiveAbsenceKind, 'time-off');
  subjectKinds.register(blackoutKind, 'time-off');
  registerRequestType(collectiveAbsenceRequestType);
  registerNotificationType(collectiveAppliedType);
}
