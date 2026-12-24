import { type ReportInput, report, reportInput } from '../../areas/services';
import { type ReleasedCell, type ReleasedCellsRegistration, registerBoard, registerReleasedCells } from '../../kernel/analytics';
import { HuvelaError } from '../../kernel/errors';
import { LocalDate, TimeZone, today } from '../../kernel/time';

const copy = 'huvela.services.analytics';
const permission = 'huvela.services.report';

const codeOf = (measure: ReportInput['measure']) => measure.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);

function releaseFor(measure: ReportInput['measure']): ReleasedCellsRegistration {
  const code = codeOf(measure);
  return {
    code: `services.${code}`, labelKey: `${copy}.${code}`, permission,
    async read(ctx, { scope, period }) {
      if (scope.kind !== 'organization') throw new HuvelaError('unsupported', { i18nKey: `${copy}.fixedScope` });
      const now = today(ctx.clock, TimeZone.utc);
      const reference = LocalDate.min(period.to, now);
      // Only whole, closed submission cohorts; never two overlapping windows over the same cohort.
      const to = reference === LocalDate.endOfMonth(reference) && reference < now
        ? reference
        : LocalDate.addDays(LocalDate.startOfMonth(reference), -1);
      const from = LocalDate.startOfMonth(to);
      const { rows } = await report(ctx, { measure, by: 'service', period: { from, to } });
      const cells: ReleasedCell[] = [];
      for (const row of rows) {
        const coordinates = { service: row.label ?? row.key };
        if (row.state === 'suppressed') {
          cells.push({ key: row.key, coordinates, state: 'suppressed', value: null, reason: 'below_minimum' });
          continue;
        }
        if (row.codes) {
          for (const { code, count } of row.codes) cells.push({ key: `${row.key}:${code}`, coordinates: { ...coordinates, outcome: code }, state: 'value', value: count, reason: null });
        }
        else if (row.value !== null) cells.push({ key: row.key, coordinates, state: 'value', value: row.value, reason: null });
        if (row.p90 !== undefined) cells.push({ key: `${row.key}:p90`, coordinates: { ...coordinates, statistic: 'P90' }, state: 'value', value: row.p90, reason: null });
      }
      return { ruleKey: measure === 'backlog' || measure === 'backlogAge' ? `${copy}.backlogRule` : `${copy}.rule`, releasedAt: null, cells };
    },
  };
}

export function register(): void {
  const measures = reportInput.shape.measure.options;
  for (const measure of measures) registerReleasedCells(releaseFor(measure));
  registerBoard({ code: 'services.insights', labelKey: `${copy}.board`, permission, audience: 'hr',
    tiles: measures.map(measure => ({ key: codeOf(measure), released: `services.${codeOf(measure)}`, display: 'table', months: 2 })),
  });
}
