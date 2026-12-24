/**
 * The Assets import sheet: one row per
 * individually tracked Asset, matched by its tag. Every row becomes the group's own `importAsset`
 * command, the write path of `saveAsset`; nothing writes a table through the import kernel. The
 * Asset Type is named by its code, the owner Legal Entity by its tax identifier.
 *
 * The import jobs run with no Host Permission (the import kernel checked `huvela.import.commit` on
 * the run), so the row's command does not ask for `huvela.assets.manage` as the screen's does.
 */
import { and, eq } from 'drizzle-orm';
import { classifyRow, commandStep, planRows, type RowPlan, type SheetDefinition } from '../../../kernel/import';
import { type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { listLegalEntities } from '../../../kernel/structure';
import { refuse } from './errors';
import { type SaveAssetInput, writeAsset } from './inventory';
import { assetKind } from './kinds';
import { assetsAsset, assetsType } from './schema';

const HEADER = 'huvela.assets.equipment.sheet.columns';

/** One row of the sheet: creates or changes an Asset through the inventory's write path. */
const importAsset = defineCommand('assets.importAsset', async (ctx, input: SaveAssetInput): Promise<{ id: Id; version: number }> => {
  const row = await writeAsset(ctx, input);
  return { id: row.id, version: row.version };
});

export const assetSheet: SheetDefinition = {
  code: 'assets.assets',
  module: 'assets',
  labelKey: 'huvela.assets.equipment.sheet.label',
  columns: [
    { code: 'tag', type: 'text', dataClass: null, required: true, headerKey: `${HEADER}.tag`, maxLength: 60 },
    { code: 'asset_type', type: 'text', dataClass: null, required: true, headerKey: `${HEADER}.asset_type`, maxLength: 60 },
    { code: 'serial_number', type: 'text', dataClass: null, headerKey: `${HEADER}.serial_number`, maxLength: 120 },
    { code: 'model', type: 'text', dataClass: null, headerKey: `${HEADER}.model`, maxLength: 120 },
    { code: 'legal_entity_tax_id', type: 'text', dataClass: null, required: true, headerKey: `${HEADER}.legal_entity_tax_id`, maxLength: 40 },
    { code: 'notes', type: 'text', dataClass: null, headerKey: `${HEADER}.notes`, maxLength: 500 },
  ],
  matchKeys: ['tag'],
  modes: ['initial_load', 'changes'],
  async plan(ctx: OperationContext, rows) {
    const types = new Map((await ctx.tx.select().from(assetsType).where(eq(assetsType.organizationId, ctx.organization.id))).map(row => [row.code, row]));
    const entities = await listLegalEntities(ctx, {});
    const digits = (value: string) => value.replace(/\D/g, '');
    return planRows(rows, async (row): Promise<RowPlan> => {
      const value = (code: string) => {
        const cell = row.values[code];
        return typeof cell === 'string' && cell.trim() !== '' ? cell.trim() : null;
      };
      const tag = value('tag')!;
      const type = types.get(value('asset_type') ?? '');
      if (!type) throw refuse('invalid_input', 'asset_type_code_unknown', ['asset_type']);
      const taxId = digits(value('legal_entity_tax_id') ?? '');
      const entity = entities.find(item => digits(item.taxId) === taxId);
      if (!entity) throw refuse('invalid_input', 'legal_entity_unknown', ['legal_entity_tax_id']);
      const input = { assetTypeId: type.id, tag, serialNumber: value('serial_number'), model: value('model'), legalEntityId: entity.id, notes: value('notes') };
      const [existing] = await ctx.tx.select().from(assetsAsset)
        .where(and(eq(assetsAsset.organizationId, ctx.organization.id), eq(assetsAsset.tag, tag)));
      if (!existing) {
        return { action: 'create', step: commandStep(importAsset, input, { created: result => ({ kind: assetKind, id: result.id, version: result.version }) }), subject: { legalEntityId: entity.id } };
      }
      const ref = { kind: assetKind, id: existing.id, version: existing.version };
      const existingType = [...types.values()].find(item => item.id === existing.assetTypeId);
      const existingEntity = entities.find(item => item.id === existing.legalEntityId);
      const classified = classifyRow({
        matchKeys: ['tag'],
        columns: ['asset_type', 'serial_number', 'model', 'legal_entity_tax_id', 'notes'],
        values: { tag, asset_type: type.code, serial_number: input.serialNumber, model: input.model, legal_entity_tax_id: entity.taxId, notes: input.notes },
        existing: [{ ref, values: { tag: existing.tag, asset_type: existingType?.code ?? null, serial_number: existing.serialNumber, model: existing.model, legal_entity_tax_id: existingEntity?.taxId ?? null, notes: existing.notes } }],
      });
      if (classified.action === 'unchanged') return { action: 'unchanged', ref, subject: { legalEntityId: entity.id } };
      return {
        action: 'update',
        ref,
        changes: classified.action === 'update' ? classified.changes : [],
        step: commandStep(importAsset, { ...input, id: existing.id }, { options: { expectedVersion: existing.version } }),
        subject: { legalEntityId: entity.id },
      };
    });
  },
};
