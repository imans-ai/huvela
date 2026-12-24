import { staffStatistics } from '../../areas/safety';
import { covers } from '../../kernel/access';
import { type ReleasedCell, type ReleasedCellsRegistration, registerBoard, registerReleasedCells } from '../../kernel/analytics';
import { belowMinimum } from '../../kernel/disclosure';
import { HuvelaError } from '../../kernel/errors';
import { Id } from '../../kernel/ids';
import { relationshipFacts } from '../../kernel/people-port';
import { listEstablishments } from '../../kernel/structure';
import { LocalDate, TimeZone, today } from '../../kernel/time';

const copy = 'huvela.safety.analytics';
const permission = 'huvela.safety.statistics_view';
const classes = ['employment', 'health_occupational'] as const;
const measures = ['occurrences', 'accident_frequency', 'accident_severity', 'days_since_lost_time'] as const;
type Measure = (typeof measures)[number];

function releaseFor(measure: Measure): ReleasedCellsRegistration {
  return {
    code: `safety.${measure}`, labelKey: `${copy}.${measure}`, permission,
    async read(ctx, { scope, period }) {
      // Scope only selects whole Establishment cells. No partial groups or subdivisions can join.
      if (scope.kind !== 'organization' && scope.kind !== 'legal_entity' && scope.kind !== 'establishment') {
        throw new HuvelaError('unsupported', { i18nKey: `${copy}.fixed_scope` });
      }
      const now = today(ctx.clock, TimeZone.utc);
      const reference = LocalDate.min(period.to, LocalDate.addDays(now, -1));
      const month = LocalDate.startOfMonth(reference === LocalDate.endOfMonth(reference) ? reference : LocalDate.addDays(LocalDate.startOfMonth(reference), -1));
      const on = LocalDate.endOfMonth(month);
      const sites = await listEstablishments(ctx, { on, ...(scope.kind === 'legal_entity' ? { legalEntityId: Id.parse(scope.id) } : {}) });
      const cells: ReleasedCell[] = [];
      for (const site of sites) {
        if (scope.kind === 'establishment' && site.id !== scope.id) continue;
        if (!await covers(ctx, { capability: permission, scope: { legalEntityIds: [site.legalEntityId] }, classes })) continue;
        const stats = await staffStatistics(ctx, { establishmentId: site.id, month });
        const coordinates: Record<string, string> = { establishment: site.attributes?.name ?? site.registrationFormatted, month: month.slice(0, 7) };
        const rate = measure === 'accident_frequency' ? stats.frequency : measure === 'accident_severity' ? stats.severity : null;
        if (rate && stats.revision !== null) {
          const def = stats.definition;
          coordinates.definition = `${def.key} (${stats.definitionVersion}, r${stats.revision})`;
          coordinates.multiplier = `×${def.multiplier}`;
          coordinates.consequences = def.consequences.join(', ');
          coordinates.inclusions = [def.commuting, def.thirdParties, def.deaths].map(included => included ? '+' : '−').join(' / ');
        }
        let value = rate ? (rate.state === 'available' ? rate.value : null) : measure === 'occurrences' ? stats.total.occurrences : stats.daysSinceLostTime;
        if (stats.revision === null) value = null;
        let state: ReleasedCell['state'] = value === null ? 'unavailable' : 'value';
        if (value !== null && measure !== 'occurrences') {
          const workforce = await relationshipFacts(ctx, { on, predicates: [{ kind: 'establishment', values: [site.id] }] });
          const people = new Set(workforce.filter(row => row.start <= on && (!row.end || row.end >= on)).map(row => row.personId));
          if (people.size === 0 || belowMinimum(people.size, 5)) {
            state = 'suppressed';
            value = null;
          }
        }
        cells.push({ key: `${site.id}:${month}`, coordinates, value, state, reason: null });
      }
      return { ruleKey: `${copy}.${measure}_rule`, releasedAt: null, cells };
    },
  };
}

export function register(): void {
  for (const measure of measures) registerReleasedCells(releaseFor(measure));
  registerBoard({
    code: 'safety.insights', labelKey: `${copy}.board`, permission, audience: 'hr',
    tiles: measures.map(key => ({ key, released: `safety.${key}`, display: 'table', months: 1 })),
  });
}
