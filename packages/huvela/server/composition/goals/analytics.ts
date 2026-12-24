import { GOALS_MANAGE, cycles, programmeStats } from '../../areas/goals';
import { type ReleasedCell, registerBoard, registerReleasedCells } from '../../kernel/analytics';
import { HuvelaError } from '../../kernel/errors';

const copy = 'huvela.goals.analytics';
const code = 'goals.programme_stats';

export function register(): void {
  registerReleasedCells({
    code, labelKey: `${copy}.label`, permission: GOALS_MANAGE,
    async read(ctx, { scope, period }) {
      if (scope.kind === 'establishment') throw new HuvelaError('unsupported', { i18nKey: `${copy}.scope` });
      const cells: ReleasedCell[] = [];
      for (const cycle of await cycles(ctx, {})) {
        if (cycle.state === 'draft' || cycle.startsOn > period.to || cycle.endsOn < period.from) continue;
        // Reuse the owner's fixed cohort. An explorer scope cannot create a new cut.
        if (scope.kind === 'unit' && cycle.scope.unitId !== scope.id) continue;
        if (scope.kind === 'legal_entity' && cycle.scope.legalEntityId !== scope.id) continue;
        try {
          const stats = await programmeStats(ctx, { cycleId: cycle.id });
          const values = stats.state === 'released'
            ? { adopted: stats.adoption.numerator, eligible: stats.adoption.denominator, updated: stats.updates.numerator, due: stats.updates.denominator, stale: stats.stale }
            : { adopted: null, eligible: null, updated: null, due: null, stale: null };
          for (const [measure, value] of Object.entries(values)) {
            cells.push({
              key: JSON.stringify([cycle.id, measure]), coordinates: { cycle: cycle.name, measure },
              state: value === null ? 'suppressed' : 'value', value, reason: value === null ? 'below_minimum' : null,
            });
          }
        }
        catch (error) {
          if (!HuvelaError.is(error) || error.code !== 'no_access') throw error;
        }
      }
      return { ruleKey: `${copy}.rule`, releasedAt: null, cells };
    },
  });
  registerBoard({ code: 'goals.insights', labelKey: `${copy}.label`, permission: GOALS_MANAGE, audience: 'hr',
    tiles: [{ key: 'programme_stats', released: code, display: 'table', months: 12 }],
  });
}
