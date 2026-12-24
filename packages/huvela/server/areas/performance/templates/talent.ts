import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { recordAuditEvent } from '../../../kernel/audit';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id, newId } from '../../../kernel/ids';
import { performancePotentialScale, performanceTalentMatrix } from '../calibration/schema';
import { PERFORMANCE_CONFIGURE, refuse, requirePermission } from './common';
import type { TemplateDefinition } from './domain/definition';

const code = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);
export const potentialScaleKind = 'performance_potential_scale';
export const talentMatrixKind = 'performance_talent_matrix';
const name = z.record(z.string().regex(/^[a-z]{2}(-[a-z]{2})?$/), z.string().trim().min(1).max(200)).refine(value => Object.keys(value).length > 0);
const label = z.object({ code, name });
const scale = z.object({ name, labels: z.array(label).min(2).max(7), id: Id.schema.optional() });
const axis = label.extend({ labels: z.array(code).min(1) });
const matrix = z.object({ name, id: Id.schema.optional(), definition: z.object({
  columns: z.array(axis).min(2).max(4), rows: z.array(axis).min(2).max(4),
  cells: z.array(z.object({ column: code, row: code, name, caption: name.optional() })).min(4).max(16),
}) });
export const talentInputs = { scale, matrix };

export const publishPotentialScale = defineCommand('performance.publishPotentialScale', async (ctx, input: z.input<typeof scale>) => {
  requirePermission(ctx, PERFORMANCE_CONFIGURE);
  const parsed = scale.safeParse(input);
  if (!parsed.success || new Set(parsed.data.labels.map(entry => entry.code)).size !== parsed.data.labels.length) throw refuse('invalid_input', 'potential_invalid');
  const id = parsed.data.id ?? newId();
  const [row] = await ctx.tx.insert(performancePotentialScale).values({ ...parsed.data, id, organizationId: ctx.organization.id, publishedAt: ctx.clock.now() }).returning();
  await recordAuditEvent(ctx, { action: 'performance.potential_scale.published', subject: { kind: potentialScaleKind, id }, changes: [{ table: performancePotentialScale, id, fields: [performancePotentialScale.labels] }] });
  return row!;
});

export const publishMatrix = defineCommand('performance.publishMatrix', async (ctx, input: z.input<typeof matrix>) => {
  requirePermission(ctx, PERFORMANCE_CONFIGURE);
  const parsed = matrix.safeParse(input);
  if (!parsed.success) throw refuse('invalid_input', 'matrix_invalid');
  const { columns, rows, cells } = parsed.data.definition;
  for (const axes of [columns, rows]) {
    const labels = axes.flatMap(entry => entry.labels);
    if (new Set(axes.map(entry => entry.code)).size !== axes.length || new Set(labels).size !== labels.length) throw refuse('invalid_input', 'matrix_invalid');
  }
  const pairs = new Set(cells.map(cell => `${cell.column}:${cell.row}`));
  if (cells.length !== columns.length * rows.length || columns.some(column => rows.some(row => !pairs.has(`${column.code}:${row.code}`)))) throw refuse('invalid_input', 'matrix_invalid');
  const id = parsed.data.id ?? newId();
  const [row] = await ctx.tx.insert(performanceTalentMatrix).values({ ...parsed.data, id, organizationId: ctx.organization.id, publishedAt: ctx.clock.now() }).returning();
  await recordAuditEvent(ctx, { action: 'performance.matrix.published', subject: { kind: talentMatrixKind, id }, changes: [{ table: performanceTalentMatrix, id, fields: [performanceTalentMatrix.definition] }] });
  return row!;
});

export async function potentialScaleOf(ctx: OperationContext, id: string) {
  const [row] = await ctx.tx.select().from(performancePotentialScale)
    .where(and(eq(performancePotentialScale.organizationId, ctx.organization.id), eq(performancePotentialScale.id, id as Id)));
  if (!row) throw refuse('invalid_input', 'potential_invalid', ['potentialScaleId']);
  return row;
}

export async function matrixOf(ctx: OperationContext, id: string) {
  const [row] = await ctx.tx.select().from(performanceTalentMatrix)
    .where(and(eq(performanceTalentMatrix.organizationId, ctx.organization.id), eq(performanceTalentMatrix.id, id as Id)));
  if (!row) throw refuse('invalid_input', 'matrix_invalid', ['matrixId']);
  return row;
}

export async function checkTalentPins(ctx: OperationContext, definition: TemplateDefinition, overall: readonly string[]) {
  const potential = definition.potentialScaleId ? (await potentialScaleOf(ctx, definition.potentialScaleId)).labels : [];
  if (!definition.matrixId) return;
  const { definition: value } = await matrixOf(ctx, definition.matrixId);
  const covers = (actual: readonly string[], mapped: readonly string[]) => actual.length === mapped.length && actual.every(code => mapped.includes(code));
  if (!covers(overall, value.columns.flatMap(axis => axis.labels)) || !covers(potential.map(label => label.code), value.rows.flatMap(axis => axis.labels))) {
    throw refuse('invalid_input', 'matrix_invalid', ['matrixId']);
  }
}

export const talentDefinitions = defineQuery('performance.talentDefinitions', async (ctx, _input: Record<string, never>) => {
  requirePermission(ctx, PERFORMANCE_CONFIGURE);
  const scales = await ctx.tx.select().from(performancePotentialScale).where(eq(performancePotentialScale.organizationId, ctx.organization.id));
  const matrices = await ctx.tx.select().from(performanceTalentMatrix).where(eq(performanceTalentMatrix.organizationId, ctx.organization.id));
  return { scales, matrices };
});
