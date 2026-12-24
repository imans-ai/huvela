/**
 * What the `rosters` group registers at boot, from its composition part: the subject kind of a
 * Roster, the `worktime.rosters` pack port, the area's own capabilities for planning and publishing
 * (the reporting-line rule writes for current reports, the self rule reaches neither), the
 * notification a publication sends, the published Planned Shifts as the top layer of the Expected
 * Day, and `late_roster_change` as a finding of the days it touched. The packs' implementations are
 * registered by the composition part itself.
 */
import { registerCapability } from '../../../kernel/access';
import { registerPort } from '../../../kernel/country';
import { subjectKinds } from '../../../kernel/ids';
import { registerNotificationType } from '../../../kernel/notifications';
import { registerPlannedShiftSource } from '../arrangements/ports';
import { registerFindingContributor } from '../results/ports';
import { PLAN_CAPABILITY, PUBLISH_CAPABILITY, rosterKind } from './kinds';
import { rosterPublishedType } from './notices';
import { rostersPort } from './ports';
import { lateChangeContributor, plannedShiftSource } from './source';

export function registerRosters(): void {
  subjectKinds.register(rosterKind, 'worktime');
  registerPort(rostersPort);
  registerCapability(PLAN_CAPABILITY, { owner: 'worktime', self: 'none', manager: 'write' });
  registerCapability(PUBLISH_CAPABILITY, { owner: 'worktime', self: 'none', manager: 'write' });
  registerNotificationType(rosterPublishedType);
  registerPlannedShiftSource(plannedShiftSource);
  registerFindingContributor(lateChangeContributor);
}
