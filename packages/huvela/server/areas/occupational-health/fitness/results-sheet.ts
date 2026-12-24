import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { commandStep, planRows, type CellValue, type SheetColumn, type SheetDefinition } from '../../../kernel/import';
import { LocalDate } from '../../../kernel/time';
import { purposes } from '../exams/ports';
import { examKind, history, MANAGE, readingDay, refuse, serving, subjectOf, writeAccess } from '../exams/store';
import { importResults, referencedCertificate } from './operations';

const key = 'huvela.occupational_health.results_sheet';
const text = z.string().trim().min(1).max(120);
const columns: SheetColumn[] = [
  ...['relationship', 'purpose', 'provider_reference', 'official', 'function', 'physician', 'council', 'registration', 'jurisdiction', 'certificate_document', 'certificate_version'].map(code => column(code, 'text')),
  column('performed_on', 'date'), column('determined_on', 'date'), column('procedures', 'text', false),
];
function column(code: string, type: SheetColumn['type'], required = true): SheetColumn {
  return { code, type, required, headerKey: `${key}.${code}`, dataClass: code.startsWith('certificate_') ? 'health_clinical' : 'health_occupational' };
}
const parse = z.object({ relationship: Id.schema, purpose: z.enum(purposes), provider_reference: z.string().regex(/^[a-zA-Z0-9_.:-]{1,100}$/),
  official: text, function: text, physician: text, council: text, registration: text, jurisdiction: text,
  certificate_document: Id.schema, certificate_version: Id.schema, performed_on: LocalDate.schema, determined_on: LocalDate.schema });
const procedureList = z.array(z.strictObject({ code: text, performedOn: LocalDate.schema })).max(50);
function rowOf(values: Readonly<Record<string, CellValue>>) {
  const parsed = parse.safeParse(values);
  if (!parsed.success) refuse('invalid_exam_result_row', 'invalid_input');
  const row = parsed.data;
  let procedures: unknown = [];
  try {
    if (values.procedures) procedures = JSON.parse(String(values.procedures));
  }
  catch { refuse('invalid_exam_result_procedures', 'invalid_input'); }
  const checked = procedureList.safeParse(procedures);
  if (!checked.success) refuse('invalid_exam_result_procedures', 'invalid_input');
  return { relationshipId: row.relationship, purpose: row.purpose, providerReference: row.provider_reference,
    official: row.official, determinedOn: row.determined_on, performedOn: row.performed_on, scope: { functionCode: row.function },
    physician: { name: row.physician, council: row.council, registration: row.registration, jurisdiction: row.jurisdiction },
    procedures: checked.data, certificate: { documentId: row.certificate_document, versionId: row.certificate_version } };
}

export const examResultsSheet: SheetDefinition = {
  code: 'occupational-health.exam_results', module: 'occupational-health', labelKey: `${key}.title`, columns,
  modes: ['changes'], matchKeys: ['relationship', 'purpose', 'performed_on', 'provider_reference'],
  jobPermissions: [MANAGE, 'huvela.documents.view', 'huvela.health_occupational.read', 'huvela.health_clinical.read'],
  inspectUpload({ header, rows }) {
    if (new Set(header).size !== header.length || header.some(code => !columns.some(column => column.code === code)) || columns.some(column => column.required && !header.includes(column.code))) refuse('invalid_exam_result_columns', 'invalid_input');
    if (!rows.length || rows.length > 100 || rows.some(row => row.cells.length !== header.length)) refuse('invalid_result_batch', 'invalid_input');
    for (const row of rows) rowOf(Object.fromEntries(header.map((code, index) => [code, row.cells[index] ?? ''])));
  },
  async plan(ctx, rows) {
    return planRows(rows, async ({ values }) => {
      const row = rowOf(values);
      const subject = await subjectOf(ctx, row.relationshipId, row.performedOn);
      if (!subject) refuse('employment_relationship', 'invalid_input');
      await writeAccess(ctx, MANAGE, subject);
      const existing = (await history(ctx, row.relationshipId)).find(item => item.state === 'concluded' && item.purpose === row.purpose && item.performedOn === row.performedOn && item.providerReference === row.providerReference);
      if (existing) return { action: 'unchanged', subject, ref: { kind: examKind, id: existing.id, version: existing.version } };
      const { rules } = await serving(ctx, subject.legalEntityId, row.determinedOn);
      if (row.determinedOn < row.performedOn || row.determinedOn > readingDay(ctx) || !Object.hasOwn(rules.conclusions, row.official)) refuse('invalid_exam_result_row', 'invalid_input');
      await referencedCertificate(ctx, subject, row.certificate);
      return { action: 'create', subject, step: commandStep(importResults, { results: [row] }, { created: ([result]) => ({ kind: examKind, id: result!.examId }) }) };
    });
  },
};
