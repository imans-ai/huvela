import { Rate } from '../../../../kernel/quantities';

export type Bucket = 'plan' | 'actual' | 'arriving' | 'committed';
export interface Contribution { readonly bucket: Bucket; readonly fte: string }

export function bridgeBuckets(contributions: readonly Contribution[]) {
  const totals = { plan: Rate.zero, actual: Rate.zero, arriving: Rate.zero, committed: Rate.zero };
  let planned = false;
  for (const { bucket, fte } of contributions) {
    if (bucket === 'plan') planned = true;
    totals[bucket] = totals[bucket].plus(Rate.parse(fte));
  }
  const { plan, actual, arriving, committed } = totals;
  return {
    plan: planned ? plan.toDecimalString() : null,
    actual: actual.toDecimalString(),
    arriving: arriving.toDecimalString(),
    committed: committed.toDecimalString(),
    openToHire: planned ? plan.minus(actual).minus(arriving).minus(committed).toDecimalString() : null,
  };
}
