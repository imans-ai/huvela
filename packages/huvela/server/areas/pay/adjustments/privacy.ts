/**
 * Processing Registry declarations of operation group `adjustments` of the `pay` area. Spread into
 * the area's `privacy.ts`.
 *
 * - `pay.collective_adjustments`: the rows of Collective Adjustments (ADR 0170): per relationship,
 *   the base pay before and after a readjustment, its explanation, the earlier raises offset and
 *   the intervals rebuilt, Data Class `compensation` (and `directory` for who planned and revised
 *   it). Basis: a legal obligation (the Collective Agreement binds the employer, CLT art. 611).
 *   Kept under `payroll.records`, like the base pay it changes. The export handler returns every
 *   row about the Person; the erase handler deletes the rows about one Legal Entity's
 *   relationships.
 *
 * The adjustments themselves and the lapsed clause decisions hold no personal data.
 */
import type { ErasureScope, ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { eraseAdjustmentRows, exportAdjustmentRows } from './privacy-handlers';
import { payAdjustment, payAdjustmentRow } from './schema';

export const privacy = [
  {
    activity: 'pay.collective_adjustments',
    purposeKey: 'huvela.pay.adjustments.privacy.collective_adjustments',
    dataClasses: ['compensation', 'directory'],
    tables: [payAdjustmentRow, payAdjustment],
    legalBasis: 'legal_obligation',
    retention: 'payroll.records',
    export: (ctx: OperationContext, personId: Id) => exportAdjustmentRows(ctx, personId),
    erase: (ctx: OperationContext, personId: Id, scope: ErasureScope) => eraseAdjustmentRows(ctx, personId, scope),
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
