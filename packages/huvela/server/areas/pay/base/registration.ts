/**
 * What the group registers at boot, called from its composition file (the fact group itself and
 * the import sheet are registered there, with the `people` and `import` registries): its subject
 * kinds, the Person Record tab's rule and the capabilities the derived rules read.
 *
 * - `huvela.pay.view`: a Grant only (a manager sees nothing of pay).
 * - `huvela.pay.view_own`: the person's own pay ("My pay"), under the self rule only and open to
 *   workers only: a pre-hire has no pay to read and a former worker reads the payslips and the
 *   documents of the Documents module, not the contractual pay of a relationship that ended (ADR
 *   0081). Registered under a code of this area, never under `huvela.self.use`.
 */
import { registerCapability } from '../../../kernel/access';
import { subjectKinds } from '../../../kernel/ids';
import { payBaseKind, payScheduleKind } from './kinds';

/** The Pay tab of the Person Record (shared with `payroll`: runs and statements sections later). */
export const PAY_TAB = 'base.pay';

/** Whether the Person Record lists the Pay tab: for a viewer whose rule covers `compensation`. */
export const payTabRule = {
  id: PAY_TAB,
  visible: (_ctx: unknown, viewer: { readonly classes: readonly string[]; can(permission: string): boolean }): boolean =>
    viewer.can('huvela.pay.view') && viewer.classes.includes('compensation'),
};

export function registerPayBase(): void {
  subjectKinds.register(payScheduleKind, 'pay');
  subjectKinds.register(payBaseKind, 'pay');
  registerCapability('huvela.pay.view', { owner: 'pay', self: 'none', manager: 'none' });
  registerCapability('huvela.pay.view_own', { owner: 'pay', self: 'read', manager: 'none' });
}
