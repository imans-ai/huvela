/**
 * Processing Registry declarations of operation group `equipment` of the `assets` area. Spread into
 * the area's `privacy.ts`.
 *
 * - `assets.custody`: Custody, Deliveries, Returns, terms, return lines, Provisions, requests,
 *   occurrences (including receipt disputes and the worker's account) and Charge Referrals;
 *   class `employment`; basis the contract; kept under the pack's
 *   `assets.custody` rule (five years after the Return in `br`, pending validation; kept
 *   without end where a pack lists no period). The
 *   export handler returns everything the Person held, with who received or inspected it redacted;
 *   the erase handler removes the Person's rows of one Legal Entity.
 */
import type { ErasureScope, ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { eraseEquipment, exportEquipment } from './privacy-handlers';
import {
  assetsChargeReferral, assetsCustody, assetsDelivery, assetsEquipmentAction, assetsOccurrence, assetsProvision, assetsRequest, assetsReturn, assetsReturnDue,
} from './schema';

export const privacy = [
  {
    activity: 'assets.custody',
    purposeKey: 'huvela.assets.equipment.privacy.custody',
    dataClasses: ['employment'],
    tables: [assetsEquipmentAction, assetsProvision, assetsDelivery, assetsCustody, assetsReturn, assetsReturnDue, assetsRequest, assetsOccurrence, assetsChargeReferral],
    legalBasis: 'contract',
    retention: 'assets.custody',
    async export(ctx: OperationContext, personId: Id) {
      return exportEquipment(ctx, personId);
    },
    async erase(ctx: OperationContext, personId: Id, scope: ErasureScope) {
      await eraseEquipment(ctx, personId, scope);
    },
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
