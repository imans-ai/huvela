import { createHash } from 'node:crypto';
import { defineInputSource, registerInputSource, type RunScope } from '../../areas/payroll';
import { acceptPayrollHandoff, handoffsForPayroll, quantitiesForPayroll } from '../../areas/worktime';
import type { OperationContext } from '../../kernel/http';
import { HuvelaError } from '../../kernel/errors';
import { payPeriods } from '../../areas/pay';

async function revisions(ctx: OperationContext, scope: RunScope) {
  if (scope.runKind !== 'regular') return [];
  const period = (await payPeriods(ctx, { payScheduleId: scope.payScheduleId, from: scope.periodFrom, to: scope.periodTo }))
    .find(item => item.from === scope.periodFrom && item.to === scope.periodTo);
  if (!period) return [];
  return handoffsForPayroll(ctx, { legalEntityId: scope.legalEntityId, payPeriodRef: `${scope.payScheduleId}:${period.key}` });
}

export const timeSource = defineInputSource({
  id: 'time',
  labelKey: 'huvela.time_off.handoffs.payroll_time',
  factTypes: [
    { type: 'time.quantity', labelKey: 'huvela.time_off.handoffs.payroll_time', unit: 'none', mapped: false },
    { type: 'time.overtime', labelKey: 'huvela.time_off.handoffs.payroll_time', unit: 'hours', mapped: true },
  ],
  streams: [],
  async readiness(ctx, scope) {
    const items = await revisions(ctx, scope);
    if (!items.length) return { state: 'not_applicable' };
    return items.some(item => item.reopenedSheets !== 0)
      ? { state: 'not_ready', reasonKey: 'huvela.time_off.handoffs.time_reopened' }
      : { state: 'ready' };
  },
  async collect(ctx, scope, relationships) {
    const relationshipIds = relationships.map(item => item.relationshipId);
    const items = await revisions(ctx, scope);
    const facts = [];
    for (const item of items) {
      const quantities = await quantitiesForPayroll(ctx, { legalEntityId: scope.legalEntityId, handoffId: item.id, relationshipIds });
      for (const row of quantities) {
        const overtime = row.kind === 'overtime' && row.unit === 'second';
        facts.push({ relationshipId: row.relationshipId, personId: row.personId, factType: overtime ? 'time.overtime' : 'time.quantity',
          qualifier: row.kind, quantity: overtime ? (row.value / 3600).toFixed(4) : String(row.value), unit: overtime ? 'hours' : row.unit,
          sourceRef: item.id, detail: { revision: item.revision, sheetId: row.sheetId, sheetVersion: row.sheetVersion,
            origin: row.origin, originDay: row.originDay, dimensions: row.dimensions, premium: row.premium, sourceResultIds: row.sourceResultIds },
        });
      }
    }
    return { facts, readings: [], watches: [], revision: createHash('sha256').update(JSON.stringify([items.map(item => [item.id, item.reopenedSheets]), facts])).digest('hex') };
  },
  async freeze(ctx, scope, _inputSetId, facts) {
    const current = await revisions(ctx, scope);
    const refs = new Set(facts.map(fact => fact.sourceRef));
    for (const item of current) {
      if (!refs.delete(item.id)) continue;
      if (item.reopenedSheets !== 0) throw new HuvelaError('version_conflict');
      await acceptPayrollHandoff(ctx, { legalEntityId: scope.legalEntityId, handoffId: item.id });
    }
    if (refs.size) throw new HuvelaError('version_conflict');
  },
});

export function register(): void {
  registerInputSource(timeSource);
}
