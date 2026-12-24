/**
 * What the `results` group registers at boot, from its composition part: the
 * `worktime.classification` pack port, the capability a manager acknowledges a report's findings
 * under (`huvela.time.acknowledge`, the area's own code: the reporting line writes, the self rule
 * does not reach it), the `worktime.recompute` due work, the reactions that mark days dirty, and
 * the Overtime Authorisation: its subject kind, the area's own capability `huvela.overtime.request`
 * (the self and reporting-line rules write) and its Request Type. The packs' implementations are
 * registered by the composition part itself.
 */
import { registerCapability } from '../../../kernel/access';
import { registerRequestType } from '../../../kernel/approvals';
import { calendarDayChanged } from '../../../kernel/calendar';
import { registerPort } from '../../../kernel/country';
import { subjectKinds } from '../../../kernel/ids';
import { subscribe } from '../../../kernel/outbox';
import { resolutionChanged } from '../../../kernel/rules';
import { registerWorkHandler } from '../../../kernel/scheduler';
import { movementApplied } from '../../people';
import { punchAttributed, punchRecorded } from '../../timeclock';
import { recomputeWork } from './dirty';
import { ACKNOWLEDGE_CAPABILITY } from './lenses';
import { OVERTIME_CAPABILITY, overtimeKind, overtimeRequestType } from './overtime';
import { classificationPort } from './ports';
import { onAttribution, onCalendarDay, onMovement, onPunch, onRecompute, onResolution } from './reactions';
import { resultSettingKind } from './settings';

export function registerResults(): void {
  registerPort(classificationPort);
  registerCapability(ACKNOWLEDGE_CAPABILITY, { owner: 'worktime', self: 'none', manager: 'write' });
  subjectKinds.register(overtimeKind, 'worktime');
  subjectKinds.register(resultSettingKind, 'worktime');
  registerCapability(OVERTIME_CAPABILITY, { owner: 'worktime', self: 'write', manager: 'write' });
  registerRequestType(overtimeRequestType);
  registerWorkHandler(recomputeWork, onRecompute);
  subscribe(punchRecorded, { name: 'worktime.resultsAfterPunch', handle: onPunch });
  subscribe(punchAttributed, { name: 'worktime.resultsAfterAttribution', handle: onAttribution });
  subscribe(movementApplied, { name: 'worktime.resultsAfterMovement', handle: onMovement });
  subscribe(calendarDayChanged, { name: 'worktime.resultsAfterCalendarDay', handle: onCalendarDay });
  subscribe(resolutionChanged, { name: 'worktime.resultsAfterResolution', handle: onResolution });
}
