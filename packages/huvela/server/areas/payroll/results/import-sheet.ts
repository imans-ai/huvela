import { and, eq } from 'drizzle-orm';
import { Id } from '../../../kernel/ids';
import { type RowPlan, type SheetColumn, type SheetDefinition, commandStep, planRows } from '../../../kernel/import';
import { payrollPackage } from '../handoff/schema';
import { refuse } from '../runs/errors';
import { findRun } from '../runs/store';
import { payrollResultKind } from './kinds';
import { receiveResult, type ReceiveResultInput } from './results';
import { resultPlanner, type ControlTotal, type ReturnedLine } from './structured';

const column = (code: string, type: SheetColumn['type'], required = false, dataClass: SheetColumn['dataClass'] = 'payroll_restricted'): SheetColumn =>
  ({ code, type, required, dataClass, headerKey: `huvela.payroll.result_sheet.${code}` });

export const resultSheet: SheetDefinition = {
  code: 'payroll.result', module: 'payroll', labelKey: 'huvela.payroll.result_sheet.title', modes: ['changes'],
  jobPermissions: ['huvela.payroll.exchange', 'huvela.payroll_financial.read', 'huvela.payroll_restricted.read'],
  matchKeys: ['package_id', 'row_number'],
  columns: [column('package_id', 'text', true, null), column('row_number', 'integer', true, null), column('legal_entity_id', 'text', true, null),
    column('registration_number', 'text', true), column('processor_code', 'text', true), column('quantity', 'decimal'), column('unit', 'text'),
    column('amount', 'decimal'), column('currency', 'text'), column('from', 'date'), column('to', 'date'), column('origin_period', 'text'),
    column('gross', 'decimal'), column('deductions', 'decimal'), column('net', 'decimal')],
  async plan(ctx, rows, context) {
    let batch: { packageId: Id; runId: Id; legalEntityId: Id; lines: ReturnedLine[]; totals: ControlTotal[]; totalKeys: Set<string>; planner: Awaited<ReturnType<typeof resultPlanner>> } | undefined;
    const plans = await planRows(rows, async ({ values }): Promise<RowPlan> => {
      const str = (key: string) => typeof values[key] === 'string' ? values[key] : null;
      const packageId = str('package_id');
      const legalEntityId = str('legal_entity_id');
      if (!Id.schema.safeParse(packageId).success || !Id.schema.safeParse(legalEntityId).success) throw refuse('invalid_input', 'result_package');
      if (!batch) {
        const [pkg] = await ctx.tx.select().from(payrollPackage).where(and(eq(payrollPackage.organizationId, ctx.organization.id), eq(payrollPackage.id, packageId as Id)));
        if (!pkg) throw refuse('invalid_input', 'result_package');
        const run = await findRun(ctx, pkg.runId);
        if (run.revision !== pkg.revision || !['handed_off', 'result_received', 'result_accepted'].includes(run.state)) throw refuse('domain_rule_violated', 'result_package');
        batch = { packageId: pkg.id, runId: run.id, legalEntityId: run.legalEntityId, lines: [], totals: [], totalKeys: new Set(), planner: await resultPlanner(ctx, run, pkg.inputSetId) };
      }
      if (batch.packageId !== packageId) throw refuse('invalid_input', 'result_package');
      const line: ReturnedLine = { legalEntityId: legalEntityId as Id, registrationNumber: str('registration_number') ?? '', processorCode: str('processor_code') ?? '',
        quantity: str('quantity'), unit: str('unit'), amount: str('amount'), currency: str('currency'), from: str('from'), to: str('to'), originPeriod: str('origin_period') };
      const matched = batch.planner.resolve(line);
      await batch.planner.authorizeLine(matched, 'huvela.payroll.exchange');
      const subject = { personId: matched.personId, legalEntityId: batch.legalEntityId };
      const gross = str('gross');
      const deductions = str('deductions');
      const net = str('net');
      if (gross !== null || deductions !== null || net !== null) {
        const totalKey = `${matched.relationshipId}:${line.currency}`;
        if (!gross || !deductions || !net || !line.currency || batch.totalKeys.has(totalKey)) throw refuse('invalid_input', 'result_values', ['totals']);
        await batch.planner.authorizeLine({ ...matched, restricted: true }, 'huvela.payroll.exchange');
        batch.totals.push({ registrationNumber: line.registrationNumber, currency: line.currency, gross, deductions, net });
        batch.totalKeys.add(totalKey);
      }
      batch.lines.push(line);
      if (batch.lines.length > 1) return { action: 'unchanged', ref: { kind: 'payroll_package', id: batch.packageId, version: null }, subject };
      const input: ReceiveResultInput = { runId: batch.runId, structured: { packageId: batch.packageId, lines: batch.lines, totals: batch.totals, importRunId: context.runId } };
      return { action: 'create', subject, step: commandStep(receiveResult, input, { created: result => ({ kind: payrollResultKind, id: result.resultVersionId }) }) };
    });
    return plans;
  },
};
