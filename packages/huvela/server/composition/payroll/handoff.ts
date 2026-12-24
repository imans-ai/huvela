/**
 * Composition registration of operation group `handoff` of the `payroll` area: the Due Work that
 * renders a Hand-off Package once its identity is fixed at approval.
 */
import { registerWorkHandler } from '../../kernel/scheduler';
import { renderPackage, renderPackageWork } from '../../areas/payroll';

export function register(): void {
  registerWorkHandler(renderPackageWork, (ctx, work) => renderPackage(ctx, work.payload.packageId));
}
