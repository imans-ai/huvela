import { and, eq } from 'drizzle-orm';
import { type RowPlan, type SheetDefinition, commandStep, planRows } from '../../../kernel/import';
import { recruitingOpening } from '../openings/schema';
import { canImportOpening, checkedContact, importIntake, intakeKind } from './intake';

const COPY = 'huvela.recruiting.intake.sheet';

export const applicationSheet: SheetDefinition = {
  code: 'recruiting.applications',
  module: 'recruiting',
  labelKey: `${COPY}.label`,
  matchKeys: ['opening_number', 'email'],
  modes: ['changes'],
  columns: [
    { code: 'opening_number', type: 'text', dataClass: null, headerKey: `${COPY}.opening_number`, required: true, maxLength: 80 },
    { code: 'name', type: 'text', dataClass: 'recruitment', headerKey: `${COPY}.name`, required: true, maxLength: 200 },
    { code: 'email', type: 'text', dataClass: 'recruitment', headerKey: `${COPY}.email`, required: true, maxLength: 254 },
    { code: 'phone', type: 'text', dataClass: 'recruitment', headerKey: `${COPY}.phone`, maxLength: 40 },
  ],
  async plan(ctx, rows, { origin }) {
    return planRows(rows, async (row): Promise<RowPlan> => {
      const [opening] = await ctx.tx.select().from(recruitingOpening).where(and(
        eq(recruitingOpening.organizationId, ctx.organization.id), eq(recruitingOpening.number, String(row.values.opening_number ?? '')),
      ));
      if (!opening || !(await canImportOpening(ctx, opening))) return { issues: [{ column: 'opening_number', code: `${COPY}.opening_unknown`, severity: 'error' }] };
      const input = { name: String(row.values.name ?? ''), email: String(row.values.email ?? ''), phone: String(row.values.phone ?? '') };
      try {
        checkedContact(input);
      }
      catch {
        return { issues: [{ column: 'email', code: `${COPY}.contact_invalid`, severity: 'error' }] };
      }
      return {
        action: 'create', subject: { personId: null, legalEntityId: opening.legalEntityId },
        step: commandStep(importIntake, { ...input, openingId: opening.id, importRunId: origin.importRunId }, {
          created: result => ({ kind: intakeKind, id: result.id, version: result.version }),
        }),
      };
    });
  },
};
