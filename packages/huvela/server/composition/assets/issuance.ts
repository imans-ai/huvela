import { deliverAtCounter, disputeEquipmentReceipt, equipmentDueFor, equipmentHeldFor, equipmentIssuanceStatuses, registerProtectiveTypeHint } from '../../areas/assets';
import { registerSource, type IssuanceSource } from '../../areas/issuance';
import { protectiveTypeNamed } from '../../areas/safety';

const source: IssuanceSource = {
  key: 'assets', owner: 'assets',
  due: equipmentDueFor,
  commit: deliverAtCounter,
  holdings: equipmentHeldFor,
  pending: equipmentIssuanceStatuses,
  dispute: disputeEquipmentReceipt,
};

export function register(): void {
  registerSource(source);
  registerProtectiveTypeHint(protectiveTypeNamed);
}
