import { cycles, distributions } from '../../areas/performance';
import { type ReleasedCell, registerBoard, registerReleasedCells } from '../../kernel/analytics';
import { HuvelaError } from '../../kernel/errors';
import { Id } from '../../kernel/ids';
import { Instant, TimeZone } from '../../kernel/time';

const copy = 'huvela.performance.analytics';
const permission = 'huvela.performance.view';
const code = 'performance.distributions';

export function register(): void {
  registerReleasedCells({
    code, labelKey: `${copy}.label`, permission,
    async read(ctx, { scope, period }) {
      if (scope.kind === 'establishment') throw new HuvelaError('unsupported', { i18nKey: `${copy}.scope` });
      const ownerScope = scope.kind === 'organization' ? scope : { kind: scope.kind, id: Id.parse(scope.id) };
      const cells: ReleasedCell[] = [];
      for (const cycle of await cycles(ctx, {})) {
        if (cycle.launchedAt === null) continue;
        const launchedOn = Instant.inZone(cycle.launchedAt, TimeZone.parse(cycle.timeZone)).date;
        if (launchedOn > period.to || (launchedOn < period.from && cycle.period.to < period.from)) continue;
        const result = await distributions(ctx, { cycleId: cycle.id, scope: ownerScope });
        const put = (measure: string, value: number | null, band: string | null = null) => {
          cells.push({
            key: JSON.stringify([cycle.id, measure, band]),
            coordinates: { cycle: cycle.name, ended_on: cycle.period.to, measure, band },
            state: value === null ? 'suppressed' : 'value', value, reason: value === null ? 'below_minimum' : null,
          });
        };
        if (result.finalBands === null) put('final_bands', null);
        else for (const band of result.finalBands) put('final_bands', band.reviews, band.band);
        put('eligible', result.participation?.eligible ?? null);
        put('participated', result.participation?.participated ?? null);
        put('feedback_given', result.feedback.given);
        put('feedback_received', result.feedback.received);
      }
      return { ruleKey: `${copy}.rule`, releasedAt: null, cells };
    },
  });
  registerBoard({ code: 'performance.insights', labelKey: `${copy}.label`, permission, audience: 'hr',
    tiles: [{ key: 'distributions', released: code, display: 'table', months: 12 }],
  });
}
