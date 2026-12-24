/**
 * What the area registers at boot, called from its composition file: its subject kinds and the
 * capabilities the access module derives rules for. The register's capabilities are reached only
 * through Grants (a manager sees nothing of the register; an employee never sees it; their own
 * deadlines reach them through the Inbox and the Agenda).
 */
import { registerCapability } from '../../../kernel/access';
import { subjectKinds } from '../../../kernel/ids';
import { OBLIGATIONS_MANAGE, OBLIGATIONS_VIEW, filerCellKind, obligationDefinitionKind, obligationKind, obligationPeriodKind } from './kinds';

export function registerObligations(): void {
  for (const kind of [obligationKind, obligationDefinitionKind, filerCellKind, obligationPeriodKind]) subjectKinds.register(kind, 'obligations');
  registerCapability(OBLIGATIONS_VIEW, { owner: 'obligations', self: 'none', manager: 'none' });
  registerCapability(OBLIGATIONS_MANAGE, { owner: 'obligations', self: 'none', manager: 'none' });
}
