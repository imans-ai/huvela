import { roundResults, surveyRounds, surveys } from '../../areas/climate';
import { type ReleasedCell, registerBoard, registerReleasedCells } from '../../kernel/analytics';
import { HuvelaError } from '../../kernel/errors';
import { TOTAL_VIEW } from '../../kernel/questionnaire';
import { Instant, TimeZone } from '../../kernel/time';

const copy = 'huvela.climate.analytics';
const permission = 'huvela.climate_results.read';

export function register(): void {
  registerReleasedCells({
    code: 'climate.round_results', labelKey: `${copy}.results`, permission,
    async read(ctx, { scope, period }) {
      if (scope.kind !== 'organization') throw new HuvelaError('unsupported', { i18nKey: `${copy}.fixedScope` });
      const cells: ReleasedCell[] = [];
      let releasedAt: Instant | null = null;
      for (const survey of await surveys(ctx, {})) {
        for (const round of await surveyRounds(ctx, { surveyId: survey.id })) {
          if (round.identityMode !== 'anonymous' || !['released', 'insufficient'].includes(round.state)) continue;
          // The scheduled close is not the actual Release date. Only skip Rounds that opened after the window.
          if (Instant.inZone(round.opensAt, TimeZone.utc).date > period.to) continue;
          try {
            const result = await roundResults(ctx, { roundId: round.id, view: TOTAL_VIEW });
            if (result.closedAt === null) continue;
            const on = Instant.inZone(result.closedAt, TimeZone.utc).date;
            if (on < period.from || on > period.to) continue;
            if (!releasedAt || Instant.isAfter(result.closedAt, releasedAt)) releasedAt = result.closedAt;
            const title = result.title['pt-br'] ?? Object.values(result.title)[0] ?? '';
            const seen = new Set<string>();
            const put = (row: string, group: string | null, measure: string, value: number | null, state: ReleasedCell['state'], reason: string | null = null) => {
              cells.push({ key: JSON.stringify([round.id, row, measure]), coordinates: { round: title, closed_on: on, reporting_group: group, measure }, state, value, reason });
            };
            if (result.outcome === 'insufficient') put(TOTAL_VIEW, null, 'results', null, 'suppressed', result.insufficient);
            if (result.outcome === 'insufficient' || result.rows.some(row => row.depth === 0)) {
              const coverage = result.coverage?.coverage ?? null;
              put(TOTAL_VIEW, null, 'coverage', coverage, coverage === null ? 'unavailable' : 'value');
              put(TOTAL_VIEW, null, 'participation', result.participation, result.participation === null ? 'suppressed' : 'value');
            }
            const views = [result];
            for (const view of result.views) {
              if (view.readable && view.groupBy.includes('reporting_group')) views.push(await roundResults(ctx, { roundId: round.id, view: view.key }));
            }
            for (const view of views) {
              for (const row of view.rows) {
                if (row.depth !== 0 && row.depth !== 2) continue;
                if (seen.has(row.key)) continue;
                seen.add(row.key);
                const group = row.labels.find(label => label.dimension === 'reporting_group');
                const label = group?.name ?? group?.value ?? null;
                if (row.depth === 2) {
                  const operations = view.groupOperations[row.key];
                  const coverage = operations?.coverage ?? null;
                  const participation = operations?.participation ?? null;
                  put(row.key, label, 'coverage', coverage, coverage !== null ? 'value' : row.state === 'hidden' ? 'suppressed' : 'unavailable');
                  put(row.key, label, 'participation', participation, participation === null ? 'suppressed' : 'value');
                }
                for (const [measure, metric] of [...Object.entries(row.themes), ['eNPS', row.enps] as const]) {
                  if (metric.state === 'bands') {
                    for (const band of metric.bands) put(row.key, label, `${measure}: ${band.value}`, band.percent, 'value');
                  }
                  else if (metric.state === 'value') put(row.key, label, measure, metric.value, 'value');
                  else put(row.key, label, measure, null, metric.state === 'hidden' ? 'suppressed' : 'not_applicable');
                }
              }
            }
          }
          catch (error) {
            if (!HuvelaError.is(error) || (error.code !== 'no_access' && error.i18nKey !== 'huvela.climate.errors.round_not_released')) throw error;
          }
        }
      }
      return { ruleKey: `${copy}.rule`, releasedAt, cells };
    },
  });
  registerBoard({ code: 'climate.insights', labelKey: `${copy}.results`, permission, audience: 'hr',
    tiles: [{ key: 'results', released: 'climate.round_results', display: 'table', months: 12 }],
  });
}
