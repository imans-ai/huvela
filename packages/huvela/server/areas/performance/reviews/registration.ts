/**
 * What the spine of the `performance` area (groups `templates`, `cycles`, `reviews`) registers at
 * boot, called from its composition file (ADR 0104):
 *
 * - the subject kinds of its records;
 * - `huvela.performance.participate` on the self and reporting-line rules, reading and writing, open
 *   to workers and former workers, releasing `performance` on both rules (a person reads their own
 *   review, a manager a current report's);
 * - `huvela.performance.view`, `.manage` and `.configure` on no derived rule (Grants only).
 *
 * The Involvement Rule `performance.reviewing_manager`, the Request Type `performance.conclusion`
 * and the documents subject authorizer are registered by the composition file itself.
 */
import { registerCapability } from '../../../kernel/access';
import { subjectKinds } from '../../../kernel/ids';
import { registerNotificationType } from '../../../kernel/notifications';
import { registerWorkHandler } from '../../../kernel/scheduler';
import {
  PERFORMANCE_ADVERSE_IMPACT_READ, PERFORMANCE_CONFIGURE, PERFORMANCE_MANAGE, PERFORMANCE_PARTICIPATE, PERFORMANCE_VIEW, cycleKind, raterKind, ratingScaleKind, reviewKind, templateKind,
} from '../templates/common';
import { cutoff, nomination, onAnsweringCutoff, onNominationCutoff, onRaterReminder, reminder, reminderType } from './work';
import { CONTEST_DECIDE, RESULTS_AMEND, RESULTS_READ } from './results';
import { contestEvidenceKind } from './contest';
import { performanceSettingsKind } from '../settings-store';

export function registerRaterWork(): void {
  registerNotificationType(reminderType);
  registerWorkHandler(nomination, onNominationCutoff);
  registerWorkHandler(cutoff, onAnsweringCutoff);
  registerWorkHandler(reminder, onRaterReminder);
}

export function registerPerformanceSpine(): void {
  for (const kind of [templateKind, ratingScaleKind, cycleKind, reviewKind, raterKind, contestEvidenceKind, performanceSettingsKind]) subjectKinds.register(kind, 'performance');
  registerCapability(PERFORMANCE_PARTICIPATE, {
    owner: 'performance',
    self: 'write',
    manager: 'write',
    stages: ['worker', 'former'],
    release: { self: ['performance'], manager: ['performance'] },
  });
  for (const code of [PERFORMANCE_VIEW, PERFORMANCE_MANAGE, PERFORMANCE_CONFIGURE, CONTEST_DECIDE, RESULTS_AMEND, RESULTS_READ, PERFORMANCE_ADVERSE_IMPACT_READ]) registerCapability(code, { owner: 'performance', self: 'none', manager: 'none' });
}
