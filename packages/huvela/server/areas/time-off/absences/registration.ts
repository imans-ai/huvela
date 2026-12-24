/**
 * What the `absences` group registers at boot, from its composition file: the subject kind of an
 * Absence, and how the self and reporting-line rules reach its capabilities: a person and their
 * manager may read (the classes do the rest: a manager reads `time` only); nobody records an
 * absence about themself or a report through a derived rule (HR does, through a Grant). Also the
 * rule of the Person Record's "Time off" tab, which the composition hands to the people area.
 */
import { registerCapability } from '../../../kernel/access';
import type { OperationContext } from '../../../kernel/http';
import { subjectKinds } from '../../../kernel/ids';
import { MANAGE, VIEW } from './access';
import { absenceKind } from './kinds';

/** The id of the Person Record tab, shared with the client contribution. */
export const TIME_OFF_TAB = 'absences.time-off';

/** The tab is listed for a viewer of time off who reads `time` about the Person. */
export const timeOffRecordTab = {
  id: TIME_OFF_TAB,
  visible: (_ctx: OperationContext, viewer: { readonly classes: readonly string[]; can(permission: string): boolean }) => viewer.can(VIEW) && viewer.classes.includes('time'),
};

export function registerTimeOffAbsences(): void {
  subjectKinds.register(absenceKind, 'time-off');
  registerCapability(VIEW, { owner: 'time-off', self: 'read', manager: 'read' });
  registerCapability(MANAGE, { owner: 'time-off', self: 'none', manager: 'none' });
}
