import { HuvelaError } from '../../../kernel/errors';
import { defineQuery } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { type RowPlan, type SheetColumn, type SheetDefinition, commandStep, planRows } from '../../../kernel/import';
import { COMPONENTS, type Component, componentsProblem } from './domain/guidance';
import { participantKind, refuse } from './kinds';
import { editableProposal, propose } from './planning';
import { worksheetExportRows } from './reads';

const KEY = 'huvela.compensation.reviews.spreadsheet';
const column = (code: string, type: SheetColumn['type'], required = false): SheetColumn => ({
  code, type, required, dataClass: 'compensation_planning', headerKey: `${KEY}.${code}`,
});
const columns = [column('proposal_id', 'text', true), column('expected_version', 'integer', true),
  ...COMPONENTS.map(key => column(key, 'decimal')), column('absolute_amount', 'decimal'),
  column('new_job_id', 'text'), column('planning_band', 'text'),
  { ...column('justification', 'text'), maxLength: 2000 }];

const csvText = (value: string): string => `"${(/^[\s\uFEFF]*[=+@-]|^['\t\r\n]/.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`;

export const exportWorksheet = defineQuery('compensation.exportWorksheet', async (ctx, input: { reviewId: Id }) => {
  const rows = await worksheetExportRows(ctx, input.reviewId);
  const lines = rows.map((row) => {
    const components = row.components ?? {};
    return [row.id, row.version, ...COMPONENTS.map(key => components[key] ?? ''),
      Object.keys(components).length === 0 ? row.newAmount ?? '' : '', row.newJobId ?? '', csvText(row.planningBand ?? ''), ''].join(',');
  });
  // Free-form justifications are not exported. An empty cell preserves the saved text on import.
  return { fileName: 'compensation.review_proposals.csv', csv: [columns.map(item => item.code).join(','), ...lines].join('\r\n') + '\r\n' };
});

export const reviewProposalSheet: SheetDefinition = {
  code: 'compensation.review_proposals', module: 'compensation', labelKey: `${KEY}.title`,
  columns, matchKeys: ['proposal_id'], modes: ['changes'],
  plan: (ctx, rows) => planRows(rows, async ({ values }): Promise<RowPlan> => {
    const parsed = Id.schema.safeParse(values.proposal_id);
    if (!parsed.success) throw refuse('invalid_input', 'proposal_unavailable', null);
    const participantId = parsed.data;
    const { row, review } = await editableProposal(ctx, participantId).catch((error: unknown) => {
      if (HuvelaError.is(error) && ['not_found', 'no_access', 'no_permission'].includes(error.code)) throw refuse('invalid_input', 'proposal_unavailable', null);
      throw error;
    });
    if (values.expected_version !== row.version) throw refuse('invalid_input', 'proposal_version', ['expected_version']);
    const components: Partial<Record<Component, string>> = {};
    for (const key of COMPONENTS) {
      const value = values[key];
      if (typeof value === 'string') components[key] = value;
    }
    const problem = componentsProblem(components, review.components);
    if (problem) throw refuse('invalid_input', problem.rule, problem.field);
    const job = values.new_job_id ? Id.schema.safeParse(values.new_job_id) : null;
    if (job && !job.success) throw refuse('invalid_input', 'component_not_in_review', ['new_job_id']);
    if (job?.data && !review.components.includes('promotion')) throw refuse('invalid_input', 'component_not_in_review', ['new_job_id']);
    const absoluteAmount = typeof values.absolute_amount === 'string' ? values.absolute_amount : null;
    if (absoluteAmount !== null && (!/^\d{1,15}(\.\d{1,2})?$/.test(absoluteAmount) || Object.keys(components).length > 0)) throw refuse('invalid_input', 'absolute_amount', ['absolute_amount']);
    const input = { participantId, components, absoluteAmount, newJobId: job?.data ?? null,
      planningBand: typeof values.planning_band === 'string' ? values.planning_band : null,
      justification: typeof values.justification === 'string' && values.justification !== '' ? values.justification : row.justification };
    const ref = { kind: participantKind, id: participantId };
    const subject = { personId: row.personId, legalEntityId: row.legalEntityId };
    const savedAbsolute = Object.keys(row.components ?? {}).length === 0 ? row.newAmount : null;
    if (COMPONENTS.every(key => components[key] === row.components?.[key])
      && absoluteAmount === savedAbsolute && input.newJobId === row.newJobId
      && input.planningBand === row.planningBand && input.justification === row.justification) return { action: 'unchanged', ref, subject };
    return { action: 'update', ref, subject, changes: [], step: commandStep(propose, input, { options: { expectedVersion: row.version } }) };
  }),
};
