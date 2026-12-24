/** What the `bank` group registers at boot: subject kinds, the manual-entry Request Type, notification types, due work and capability rules. */
import { registerCapability } from '../../../kernel/access';
import { registerRequestType } from '../../../kernel/approvals';
import { subjectKinds } from '../../../kernel/ids';
import { registerNotificationType } from '../../../kernel/notifications';
import { registerWorkHandler } from '../../../kernel/scheduler';
import { hourBankEntryKind, hourBankLotKind, hourBankPlanKind, manualEntryKind, reservationKind } from './kinds';
import { manualEntryType } from './manual';
import { lotExpiringType, manualEntryDecidedType } from './notices';
import { lotExpiringWork, warnLotExpiring } from './work';

export function registerBank(): void {
  for (const kind of [hourBankPlanKind, hourBankEntryKind, hourBankLotKind, manualEntryKind, reservationKind]) subjectKinds.register(kind, 'worktime');
  registerRequestType(manualEntryType);
  registerNotificationType(lotExpiringType);
  registerNotificationType(manualEntryDecidedType);
  registerWorkHandler(lotExpiringWork, warnLotExpiring);
  registerCapability('huvela.hour_bank.adjust', { owner: 'worktime', self: 'none', manager: 'none' });
}
