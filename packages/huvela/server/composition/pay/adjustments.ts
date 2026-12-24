/**
 * Composition registration of operation group `adjustments` of the `pay` area (ADR 0170): the
 * readjustment Rule Parameters (so an agreement's clause may set them), the Brazil pack's
 * `pay.adjustment` (the `generic` pack implements none), the group's subject kinds and the Request
 * Type `pay.collective_adjustment`. Run at boot by `server/composition/pay.ts`, in the group order.
 * The stream `pay.collective_adjustment` is declared where it is defined; a payroll run's lock
 * watches it through the `pay` Input Source (`server/composition/payroll/inputs.ts`).
 */
import { registerRequestType } from '../../kernel/approvals';
import { registerPortImplementation } from '../../kernel/country';
import { registerRuleParameter } from '../../kernel/rules';
import { READJUSTMENT_PARAMETERS, adjustmentRequestType, registerPayAdjustments } from '../../areas/pay';
import { brPayAdjustment } from '../../packs/br/pay';

export function register(): void {
  registerRuleParameter(...READJUSTMENT_PARAMETERS);
  registerPortImplementation(brPayAdjustment);
  registerPayAdjustments();
  registerRequestType(adjustmentRequestType);
}
