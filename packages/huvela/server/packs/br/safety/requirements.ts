/**
 * The Brazil Country Pack's implementation of the `safety.requirements` port.
 */
import { requirementsPack, type RequirementsPack } from '../../../areas/safety/ports';
import { implementPort } from '../../../kernel/country/ports';
import { br } from '../pack';

export const brazilRequirements: RequirementsPack = {
  equipmentTypes: ['safety_boots', 'hearing_protection', 'protective_gloves', 'safety_glasses', 'harness', 'hard_hat', 'respiratory_protection', 'flame_resistant_clothing'],
  rules: [
    { code: 'nr35', kind: 'training', target: 'nr35', activities: ['work_at_height'], dueDays: 0, intervalDays: null, blocks: ['work_at_height'] },
    { code: 'nr33', kind: 'training', target: 'nr33', activities: ['confined_space'], dueDays: 0, intervalDays: null, blocks: ['confined_space'] },
    { code: 'nr10', kind: 'training', target: 'nr10', activities: ['electrical_work'], dueDays: 0, intervalDays: null, blocks: ['electrical_work'] },
  ],
  // NR-6. Never infer purchase validity from expiry alone.
  checkIssue(item, date) {
    if (item.productExpiry && item.productExpiry < date) return 'expired_product';
    const ca = item.certificate;
    if (!ca || !ca.number.trim() || ca.checkedOn > date) return 'unknown';
    const purchased = item.purchasedOn;
    if (purchased && purchased <= date && item.lot && ca.validFrom && purchased >= ca.validFrom && purchased <= ca.validUntil) return 'valid';
    if ((ca.validFrom && date < ca.validFrom) || date > ca.validUntil) return 'invalid_certificate';
    return 'valid';
  },
};

export const brSafetyRequirements = implementPort(br, requirementsPack, brazilRequirements);
