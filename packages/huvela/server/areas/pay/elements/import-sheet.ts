import { defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type SheetDefinition, commandStep, planRows } from '../../../kernel/import';
import { listLegalEntities } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { ELEMENT_KINDS, type ElementKind } from './domain/elements';
import { elementByCode, proposeClassification, saveElement } from './elements';
import { payElementKind } from './kinds';

const KEY = 'huvela.pay.elements.processor_sheet';
const REQUIRED = ['entity_tax_id', 'code', 'description', 'kind', 'rubric_table', 'nature', 'social_security', 'income_tax', 'fgts'] as const;

const importRubric = defineCommand('pay.importProcessorRubric', async (ctx, input: {
  legalEntityId: Id;
  importRunId: Id;
  code: string;
  description: string;
  kind: ElementKind;
  validFrom: LocalDate;
  packData: Readonly<Record<string, unknown>>;
}) => {
  const element = await elementByCode(ctx, input.code) ?? await saveElement(ctx, {
    code: input.code, names: { 'pt-br': input.description }, kind: input.kind,
    inputUnit: 'amount', calculationKinds: ['fixed_amount'], recurrence: 'both', changeChannel: 'command', fixedPay: false,
  });
  return proposeClassification(ctx, { elementId: element.id, legalEntityId: input.legalEntityId, validFrom: input.validFrom, active: true, packData: input.packData, evidence: `Import Run ${input.importRunId}` });
});

export const processorRubricSheet: SheetDefinition = {
  code: 'pay.processor_rubrics',
  module: 'pay',
  labelKey: `${KEY}.label`,
  columns: [
    ...REQUIRED.map(code => ({ code, type: 'text' as const, dataClass: null, required: true, headerKey: `${KEY}.${code}`, maxLength: 200 })),
    { code: 'valid_from', type: 'date', dataClass: null, required: true, headerKey: `${KEY}.valid_from` },
  ],
  matchKeys: ['entity_tax_id', 'code', 'valid_from'],
  modes: ['initial_load', 'changes'],
  async plan(ctx, rows, context) {
    const entities = await listLegalEntities(ctx, { includeInactive: true });
    const normalTaxId = (value: string) => value.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
    return planRows(rows, async (row) => {
      const text = (column: string) => String(row.values[column] ?? '').trim();
      const entity = entities.find(candidate => normalTaxId(candidate.taxId) === normalTaxId(text('entity_tax_id')));
      if (!entity) return { issues: [{ column: 'entity_tax_id', code: `${KEY}.entity_unknown`, severity: 'error' }] };
      const code = text('code');
      const kind = ELEMENT_KINDS.find(value => value === text('kind'));
      const existing = await elementByCode(ctx, code);
      if (!kind || (existing && existing.kind !== kind)) return { issues: [{ column: 'kind', code: `${KEY}.invalid_kind`, severity: 'error' }] };
      const step = commandStep(importRubric, {
        legalEntityId: entity.id, importRunId: context.origin.importRunId, code, description: text('description'), kind,
        validFrom: LocalDate.parse(text('valid_from')),
        packData: { nature: text('nature'), rubricTable: text('rubric_table'), incidences: { socialSecurity: text('social_security'), incomeTax: text('income_tax'), fgts: text('fgts') } },
      }, { created: result => ({ kind: 'pay.processor_rubrics', id: result.id, version: result.version }) });
      return existing
        ? { action: 'update', ref: { kind: payElementKind, id: existing.id, version: existing.version }, subject: { legalEntityId: entity.id }, changes: [], step }
        : { action: 'create', subject: { legalEntityId: entity.id }, step };
    });
  },
};
