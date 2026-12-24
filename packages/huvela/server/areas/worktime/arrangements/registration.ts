/**
 * What the `arrangements` group registers at boot, from its composition part: the subject kinds of
 * its records, the `worktime.arrangements` pack port and the `worktime.*` Rule Parameter catalogue.
 * The packs' implementations, the fact group and the Person Record tab are registered by the
 * composition part itself (they belong to other modules' registries).
 */
import { registerPort } from '../../../kernel/country';
import { subjectKinds } from '../../../kernel/ids';
import { registerRuleParameter } from '../../../kernel/rules';
import { crewKind, scheduleKind, shiftTemplateKind } from './kinds';
import { arrangementsPort, worktimeParameters } from './ports';

export function registerArrangements(): void {
  subjectKinds.register(scheduleKind, 'worktime');
  subjectKinds.register(shiftTemplateKind, 'worktime');
  subjectKinds.register(crewKind, 'worktime');
  registerPort(arrangementsPort);
  registerRuleParameter(...worktimeParameters);
}
