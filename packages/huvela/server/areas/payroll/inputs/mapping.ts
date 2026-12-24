/**
 * The per-Legal-Entity Input Mapping: (fact type, qualifier) → Pay Element. A Legal Entity with no
 * row for a fact type falls back to the default mapping by element code; an unmapped fact is a
 * blocking finding. Organization settings: routes check `huvela.payroll.configure`. The mapping is
 * undated: a run's sets record its version, and the approval and the dispatch compare it.
 */
import { and, asc, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import { elementByCode, elementsForPayroll } from '../../pay';
import { payrollToday, payrollMappingKind } from '../runs/kinds';
import { contentHash } from '../runs/hash';
import { notFound, refuse } from '../runs/errors';
import { DEFAULT_MAPPING, factTypes } from './ports';
import { payrollInputMapping } from './schema';

export interface MappingView {
  readonly id: Id | null;
  readonly legalEntityId: Id;
  readonly factType: string;
  readonly factLabelKey: string | null;
  readonly qualifier: string;
  readonly elementId: Id | null;
  /** `organization` for a row of the Legal Entity, `default` for the fallback by code, `none` when unmapped. */
  readonly origin: 'organization' | 'default' | 'none';
  readonly version: number;
}

/** The resolved mapping of a Legal Entity: its rows, and the default for each mapped fact type it does not cover. */
export async function mappingOf(ctx: OperationContext, legalEntityId: Id): Promise<{ readonly rows: readonly MappingView[]; readonly version: string; resolve(factType: string, qualifier: string): Id | null }> {
  const stored = await ctx.tx.select().from(payrollInputMapping)
    .where(and(eq(payrollInputMapping.organizationId, ctx.organization.id), eq(payrollInputMapping.legalEntityId, legalEntityId)))
    .orderBy(asc(payrollInputMapping.factType), asc(payrollInputMapping.qualifier));
  const types = factTypes();
  const rows: MappingView[] = stored.map(row => ({
    id: row.id,
    legalEntityId,
    factType: row.factType,
    factLabelKey: types.get(row.factType)?.labelKey ?? null,
    qualifier: row.qualifier,
    elementId: row.elementId,
    origin: 'organization',
    version: row.version,
  }));
  for (const type of types.values()) {
    if (!type.mapped || stored.some(row => row.factType === type.type)) continue;
    const code = DEFAULT_MAPPING[type.type];
    const element = code ? await elementByCode(ctx, code) : null;
    rows.push({ id: null, legalEntityId, factType: type.type, factLabelKey: type.labelKey, qualifier: '', elementId: element?.id ?? null, origin: element ? 'default' : 'none', version: 0 });
  }
  const version = contentHash(rows.map(row => [row.factType, row.qualifier, row.elementId]));
  return {
    rows,
    version,
    resolve(factType, qualifier) {
      const exact = rows.find(row => row.factType === factType && row.qualifier === qualifier && row.elementId);
      if (types.get(factType)?.exactDeductionMapping) return qualifier && exact?.origin === 'organization' ? exact.elementId : null;
      return exact?.elementId ?? rows.find(row => row.factType === factType && row.qualifier === '' && row.elementId)?.elementId ?? null;
    },
  };
}

/** The Input Mapping of a Legal Entity as Payroll settings shows it. */
export const inputMappings = defineQuery('payroll.inputMappings', async (ctx, input: { legalEntityId: Id }): Promise<readonly MappingView[]> => {
  await getLegalEntity(ctx, { id: input.legalEntityId });
  return (await mappingOf(ctx, input.legalEntityId)).rows;
});

/**
 * Sets or clears the element of one (fact type, qualifier) for a Legal Entity. Changing the mapping
 * changes the mapping version, so a run refreshed afterwards shows it in "changed since submitted".
 */
export const saveInputMapping = defineCommand('payroll.saveInputMapping', async (ctx, input: { legalEntityId: Id; factType: string; qualifier?: string | null; elementId: Id | null }): Promise<readonly MappingView[]> => {
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const type = factTypes().get(input.factType);
  if (!type || !type.mapped) throw refuse('invalid_input', 'fact_type', ['factType']);
  const qualifier = input.qualifier?.trim() ?? '';
  if (type.exactDeductionMapping && !qualifier) throw refuse('invalid_input', 'fact_type', ['qualifier']);
  const [current] = await ctx.tx.select().from(payrollInputMapping)
    .where(and(
      eq(payrollInputMapping.organizationId, ctx.organization.id),
      eq(payrollInputMapping.legalEntityId, entity.id),
      eq(payrollInputMapping.factType, input.factType),
      eq(payrollInputMapping.qualifier, qualifier),
    ))
    .limit(1);
  if (input.elementId !== null) {
    const { elements } = await elementsForPayroll(ctx, { legalEntityId: entity.id, elementIds: [input.elementId], date: payrollToday(ctx) });
    const element = elements.get(input.elementId);
    if (!element || element.archived) throw notFound('pay_element');
    if (type.exactDeductionMapping && element.kind !== 'deduction') throw refuse('invalid_input', 'fact_type', ['elementId']);
  }
  let id: Id;
  if (input.elementId === null) {
    if (!current) throw notFound('payroll_input_mapping');
    await ctx.tx.delete(payrollInputMapping).where(and(eq(payrollInputMapping.organizationId, ctx.organization.id), eq(payrollInputMapping.id, current.id)));
    id = current.id;
  }
  else if (current) {
    await ctx.tx.update(payrollInputMapping)
      .set({ elementId: input.elementId, version: current.version + 1, updatedAt: ctx.clock.now() })
      .where(and(eq(payrollInputMapping.organizationId, ctx.organization.id), eq(payrollInputMapping.id, current.id)));
    id = current.id;
  }
  else {
    id = newId();
    await ctx.tx.insert(payrollInputMapping).values({ id, organizationId: ctx.organization.id, legalEntityId: entity.id, factType: input.factType, qualifier, elementId: input.elementId });
  }
  await recordAuditEvent(ctx, {
    action: input.elementId === null ? 'payroll.input_mapping.cleared' : 'payroll.input_mapping.saved',
    subject: { kind: payrollMappingKind, id, legalEntityId: entity.id },
    reason: `${input.factType}${qualifier ? `:${qualifier}` : ''}`,
    changes: [{ table: payrollInputMapping, id, fields: [payrollInputMapping.factType, payrollInputMapping.qualifier, payrollInputMapping.elementId] }],
  });
  return (await mappingOf(ctx, entity.id)).rows;
});
