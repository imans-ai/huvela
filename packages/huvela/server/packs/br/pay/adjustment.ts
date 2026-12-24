/**
 * The Brazil Country Pack's implementation of the `pay.adjustment` port (ADR 0170): the rows of a
 * Collective Adjustment from a readjustment clause, read as `./domain/readjustment.ts` explains
 * (not legal advice). Registered from the `pay`
 * area's `adjustments` composition part.
 */
import { type PayAdjustmentPort, payAdjustmentPort } from '../../../areas/pay/ports';
import { implementPort } from '../../../kernel/country/ports';
import { br } from '../pack';
import { planReadjustmentRows } from './domain/readjustment';

const adjustment: PayAdjustmentPort = {
  planRows: (clause, population, effectDate) => planReadjustmentRows(clause, population, effectDate),
};

/** Collective Adjustment rows for Brazilian Legal Entities. */
export const brPayAdjustment = implementPort(br, payAdjustmentPort, adjustment);
