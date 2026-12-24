import { departureFactorAnalytics, earlyExitAnalytics, hiringAnalytics } from '../../areas/journeys';
import { type ReleasedCellsRegistration, registerBoard, registerReleasedCells } from '../../kernel/analytics';
import { HuvelaError } from '../../kernel/errors';
import { LocalDate, TimeZone, today } from '../../kernel/time';

const copy = 'huvela.journeys.analytics';
const names = ['time_to_ready', 'cleared_on_time', 'early_exits', 'departure_factors'] as const;
type Name = (typeof names)[number];

function releaseFor(name: Name): ReleasedCellsRegistration {
  return {
    code: `journeys.${name}`, labelKey: `${copy}.${name}`, permission: name === 'departure_factors' ? 'huvela.exit_interviews.read' : name === 'early_exits' ? 'huvela.journeys.view' : 'huvela.hiring.view',
    async read(ctx, { scope, period }) {
      if (scope.kind !== 'organization') throw new HuvelaError('unsupported', { i18nKey: `${copy}.fixedScope` });
      // A board date selects a calendar release, never a partial month or caller-selected range.
      const reference = LocalDate.min(period.to, today(ctx.clock, TimeZone.utc));
      const to = reference === LocalDate.endOfMonth(reference) && reference < today(ctx.clock, TimeZone.utc)
        ? reference
        : LocalDate.addDays(LocalDate.startOfMonth(reference), -1);
      const window = { from: LocalDate.startOfMonth(LocalDate.addMonths(to, -11)), to };
      const cells = name === 'departure_factors'
        ? await departureFactorAnalytics(ctx, window)
        : name === 'early_exits'
          ? await earlyExitAnalytics(ctx, window)
          : await hiringAnalytics(ctx, { report: name, period: window });
      return { ruleKey: `${copy}.${name}_rule`, releasedAt: null, cells };
    },
  };
}

export function register(): void {
  for (const name of names) registerReleasedCells(releaseFor(name));
  registerBoard({ code: 'journeys.insights', labelKey: `${copy}.board`, permission: 'huvela.journeys.view', audience: 'hr',
    tiles: names.map(key => ({ key, released: `journeys.${key}`, display: 'table', months: 12 })),
  });
}
