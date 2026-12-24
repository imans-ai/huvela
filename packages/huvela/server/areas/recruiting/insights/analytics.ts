import { covers } from '../../../kernel/access';
import type { Period, ReleasedCell, StandardScope } from '../../../kernel/analytics';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import { Instant, LocalDate } from '../../../kernel/time';
import { RECRUITING_INSIGHTS, openingFunnel, requisitionAgeing, sourceReport, timeToFill } from './reports';

const copy = 'huvela.recruiting.insights.analytics';
export const RECRUITING_ANALYTICS_REPORTS = ['time_to_fill', 'time_to_hire', 'stage_conversion', 'source_effectiveness', 'offer_acceptance', 'requisition_ageing'] as const;
type Report = (typeof RECRUITING_ANALYTICS_REPORTS)[number];
type Window = { readonly from: Instant; readonly until: Instant };

function cell(coordinates: ReleasedCell['coordinates'], value: number | null): ReleasedCell {
  return { key: JSON.stringify(coordinates), coordinates, value, state: value === null ? 'not_applicable' : 'value', reason: value === null ? 'zero_denominator' : null };
}

function median(values: readonly number[]): number | null {
  const sorted = [...values].sort((a, b) => a - b);
  const left = sorted[Math.floor((sorted.length - 1) / 2)];
  const right = sorted[Math.floor(sorted.length / 2)];
  return left === undefined || right === undefined ? null : (left + right) / 2;
}

// A distribution of Slot durations without an individually addressable result for each hire.
const band = (days: number) => days < 15 ? 'under_15_days' : days < 30 ? '15_to_29_days' : days < 60 ? '30_to_59_days' : '60_or_more_days';

async function report(ctx: OperationContext, name: Report, window: Window): Promise<readonly ReleasedCell[]> {
  if (name === 'time_to_fill' || name === 'time_to_hire') {
    return (await timeToFill(ctx, window)).flatMap(({ openingId, distribution }) => {
      if (!distribution.length) return [];
      const values = distribution.map(row => name === 'time_to_fill' ? row.fillDays : row.hireDays);
      const result = [cell({ opening: openingId, measure: 'median_days' }, median(values))];
      if (name === 'time_to_fill') result.push(cell({ opening: openingId, measure: 'median_to_start_days' }, median(distribution.map(row => row.toStartDays))));
      for (const group of new Set(values.map(band))) result.push(cell({ opening: openingId, band: group, measure: 'slots' }, values.filter(value => band(value) === group).length));
      return result;
    });
  }
  if (name === 'stage_conversion') {
    return (await openingFunnel(ctx, window)).flatMap(({ kind, entered, reached }) => [cell({ stage: kind, measure: 'entered' }, entered), cell({ stage: kind, measure: 'reached' }, reached)]);
  }
  if (name === 'requisition_ageing') {
    const rows = await requisitionAgeing(ctx, { until: window.until });
    return [...new Set(rows.map(row => row.requisitionId))].flatMap((requisition) => {
      const values = rows.filter(row => row.requisitionId === requisition).map(row => row.days);
      return [...new Set(values.map(band))].map(group => cell({ requisition, band: group, measure: 'slots' }, values.filter(value => band(value) === group).length));
    });
  }
  const rows = await sourceReport(ctx, window);
  if (name === 'offer_acceptance') {
    const accepted = rows.reduce((sum, row) => sum + row.accepted, 0);
    const decided = rows.reduce((sum, row) => sum + row.decidedOffers, 0);
    return [cell({ measure: 'share' }, decided ? accepted / decided : null)];
  }
  return rows.filter(row => row.candidacies || row.interviews || row.offers || row.hires).flatMap(({ source, candidacies, interviews, offers, hires }) => [
    cell({ source, measure: 'candidacies' }, candidacies), cell({ source, measure: 'interviews' }, interviews),
    cell({ source, measure: 'offers' }, offers), cell({ source, measure: 'hires' }, hires),
  ]);
}

export const recruitingAnalytics = defineQuery('recruiting.analytics', async (ctx, { name, scope, period }: { name: Report; scope: StandardScope; period: Period }) => {
  if (scope.kind !== 'organization') throw new HuvelaError('unsupported', { i18nKey: `${copy}.fixedScope` });
  if (!await covers(ctx, { capability: RECRUITING_INSIGHTS, classes: ['recruitment'], scope: {} })) throw new HuvelaError('no_access');
  return {
    ruleKey: `${copy}.${name}_rule`, releasedAt: null,
    cells: await report(ctx, name, { from: Instant.parse(`${period.from}T00:00:00Z`), until: Instant.parse(`${LocalDate.addDays(period.to, 1)}T00:00:00Z`) }),
  };
});
