/**
 * Processing Registry declarations of operation group `base` of the `pay` area. Spread into the
 * area's `privacy.ts`.
 *
 * - `pay.base_pay`: base pay of every relationship, Data Class `compensation` (and `directory` for
 *   who recorded each row). Basis: the contract. Kept under the retention rule `payroll.records`
 *   (the log's `payroll_record`, decided): counted from the end of the last relationship with the
 *   Legal Entity, never shorter than the personnel record. The export handler returns every row,
 *   history and superseded rows included; the erase handler deletes one Legal Entity's rows.
 */
import type { ErasureScope, ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { eraseBasePay, exportBasePay } from './privacy-handlers';
import { payBase, paySubject } from './schema';

export const privacy = [
  {
    activity: 'pay.base_pay',
    purposeKey: 'huvela.pay.base.privacy.base_pay',
    dataClasses: ['compensation', 'directory'],
    tables: [payBase, paySubject],
    legalBasis: 'contract',
    retention: 'payroll.records',
    export: (ctx: OperationContext, personId: Id) => exportBasePay(ctx, personId),
    erase: (ctx: OperationContext, personId: Id, scope: ErasureScope) => eraseBasePay(ctx, personId, scope),
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
