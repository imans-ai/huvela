import { populationSpine, spine } from '../../people';
import { readAggregate } from '../../../kernel/access';
import { ANALYTICS_CAPABILITY, evaluate } from '../../../kernel/analytics';
import { HuvelaError } from '../../../kernel/errors';
import type { OperationContext } from '../../../kernel/http';
import { LocalDate } from '../../../kernel/time';

/** Reconcile start-of-month changes against independent stocks. A departure changes the stock
 * the day after its last active day, even though the exits metric records that last active day. */
export async function reconcileHeadcount(ctx: OperationContext, on: LocalDate) {
  const from = LocalDate.startOfMonth(on);
  const openingDay = LocalDate.addDays(from, -1);
  const scope = { kind: 'organization' } as const;
  const period = { from: openingDay, to: on };
  try {
    const coverage = await populationSpine.coverage(ctx, scope);
    if (coverage.completeSince && coverage.completeSince > openingDay) return null;
    const { value: rows } = await readAggregate(ctx, {
      capability: ANALYTICS_CAPABILITY,
      classes: ['employment'],
      subject: populationSpine.subject,
      subjectKind: populationSpine.subjectKind,
      describe: { metric: 'insights.headcount_reconciliation' },
      query: async ({ where }) => {
        const authorized = await populationSpine.rows(ctx, { where, period, asKnownAt: null });
        return spine(ctx, { period, relationshipIds: [...new Set(authorized.map(row => row.relationshipId))] });
      },
    });
    const transfer = await evaluate(ctx, {
      metric: 'people.transfers_out', granularity: 'total', scope,
      period: { from: openingDay, to: LocalDate.addDays(on, -1) },
      filters: { counts_as_headcount: ['true'] },
    });
    const outbound = transfer.cells.find(cell => cell.state === 'value')?.value;
    if (outbound === null || outbound === undefined) return null;

    let opening = 0;
    let closing = 0;
    let hires = 0;
    let exits = 0;
    let inbound = 0;
    let otherChanges = outbound; // Chained endings below include outbound transfers already.
    for (const row of rows) {
      if (row.values.counts_as_headcount !== 'true') continue;
      if (row.from <= openingDay && (row.to === null || row.to >= openingDay)) opening += 1;
      if (row.from <= on && (row.to === null || row.to >= on)) closing += 1;
      if (row.from >= from) {
        if (row.from !== row.relationshipStart) otherChanges += 1;
        else if (row.values.succession_kind === 'group_transfer') inbound += 1;
        else if (row.values.succession_kind === null || row.values.succession_kind === 'rehire') hires += 1;
        else otherChanges += 1;
      }
      if (row.to !== null && row.to >= openingDay && row.to < on) {
        if (row.ending && !row.ending.chained) exits += 1;
        else otherChanges -= 1;
      }
    }
    const calculated = opening + hires - exits + inbound - outbound + otherChanges;
    return { from, to: on, opening, hires, exits, inbound, outbound, otherChanges, closing, balanced: calculated === closing };
  }
  catch (error) {
    if (HuvelaError.is(error, 'no_access')) return null;
    throw error;
  }
}
