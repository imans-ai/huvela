import { examCompliance } from '../../areas/occupational-health';
import { type ReleasedCell, type ReleasedCellsRegistration, registerBoard, registerReleasedCells } from '../../kernel/analytics';
import { HuvelaError } from '../../kernel/errors';
import { Id } from '../../kernel/ids';
import { listEstablishments } from '../../kernel/structure';
import { LocalDate, TimeZone, today } from '../../kernel/time';

const copy = 'huvela.occupational_health.analytics';
const permission = 'huvela.occupational_health.view';
const measures = { exam_compliance: 'rate', exams_due: 'due', exams_compliant: 'compliant' } as const;
type Measure = keyof typeof measures;
const codes: readonly Measure[] = ['exam_compliance', 'exams_due', 'exams_compliant'];

function releaseFor(measure: Measure): ReleasedCellsRegistration {
  return {
    code: `occupational-health.${measure}`, labelKey: `${copy}.${measure}`, permission,
    async read(ctx, { scope, period }) {
      if (scope.kind !== 'organization' && scope.kind !== 'legal_entity' && scope.kind !== 'establishment') {
        throw new HuvelaError('unsupported', { i18nKey: `${copy}.fixed_scope` });
      }
      const reference = LocalDate.min(period.to, LocalDate.addDays(today(ctx.clock, TimeZone.utc), -1));
      const month = LocalDate.startOfMonth(reference === LocalDate.endOfMonth(reference) ? reference : LocalDate.addDays(LocalDate.startOfMonth(reference), -1));
      const sites = await listEstablishments(ctx, { on: LocalDate.endOfMonth(month), ...(scope.kind === 'legal_entity' ? { legalEntityId: Id.parse(scope.id) } : {}) });
      const cells: ReleasedCell[] = [];
      for (const site of sites) {
        if (scope.kind === 'establishment' && site.id !== scope.id) continue;
        const result = await examCompliance(ctx, { establishmentId: site.id, month });
        if (result.state === 'no_access') continue;
        cells.push({
          key: `${site.id}:${month}`, coordinates: { establishment: site.attributes?.name ?? site.registrationFormatted, month: month.slice(0, 7) },
          state: result.state, value: result.state === 'value' ? result[measures[measure]] : null, reason: null,
        });
      }
      return { ruleKey: `${copy}.rule`, releasedAt: null, cells };
    },
  };
}

export function register(): void {
  for (const code of codes) registerReleasedCells(releaseFor(code));
  registerBoard({
    code: 'occupational-health.insights', labelKey: `${copy}.board`, permission, audience: 'hr',
    tiles: codes.map(key => ({ key, released: `occupational-health.${key}`, display: 'table', months: 1 })),
  });
}
