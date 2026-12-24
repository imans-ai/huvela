/**
 * Pipeline Templates: a named, ordered list of stages over the closed stage kinds, which an Opening
 * copies when it opens. Saving replaces the stages as a whole and checks the pipeline (one
 * `application` stage, one `offer` stage last, `sourcing` only first). A template in use is never
 * changed under an Opening: the Opening holds its own copy.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { STAGE_KINDS, type StageKind, stageProblem } from './domain/model';
import { groupErrors, text } from './errors';
import { RECRUITING_CONFIGURE, pipelineTemplateKind } from './kinds';
import { recruitingPipelineTemplate, recruitingPipelineTemplateStage } from './schema';

const { refuse, notFound, noPermission } = groupErrors('configuration');

export interface TemplateStageInput {
  readonly kind: StageKind;
  readonly name: string;
  readonly expectedDays?: number | null;
}

export interface PipelineTemplateInput {
  /** Absent: a new template. */
  readonly id?: Id | null;
  readonly name: string;
  readonly description?: string | null;
  readonly active?: boolean;
  readonly stages: readonly TemplateStageInput[];
}

export interface TemplateStageView {
  readonly kind: StageKind;
  readonly name: string;
  readonly expectedDays: number | null;
}

export interface PipelineTemplateView {
  readonly id: Id;
  readonly name: string;
  readonly description: string | null;
  readonly active: boolean;
  readonly version: number;
  readonly stages: readonly TemplateStageView[];
}

type TemplateRow = typeof recruitingPipelineTemplate.$inferSelect;

async function stagesOf(ctx: OperationContext, templateIds: readonly Id[]): Promise<Map<Id, TemplateStageView[]>> {
  const out = new Map<Id, TemplateStageView[]>();
  if (templateIds.length === 0) return out;
  const rows = await ctx.tx.select().from(recruitingPipelineTemplateStage)
    .where(and(eq(recruitingPipelineTemplateStage.organizationId, ctx.organization.id), inArray(recruitingPipelineTemplateStage.templateId, [...templateIds])))
    .orderBy(asc(recruitingPipelineTemplateStage.ordinal));
  for (const row of rows) {
    const list = out.get(row.templateId) ?? [];
    list.push({ kind: row.kind, name: row.name, expectedDays: row.expectedDays });
    out.set(row.templateId, list);
  }
  return out;
}

const viewOf = (row: TemplateRow, stages: readonly TemplateStageView[]): PipelineTemplateView => ({
  id: row.id,
  name: row.name,
  description: row.description,
  active: row.active,
  version: row.version,
  stages,
});

/** Every Pipeline Template with its stages, active first, by name. */
export async function pipelineTemplates(ctx: OperationContext): Promise<PipelineTemplateView[]> {
  const rows = await ctx.tx.select().from(recruitingPipelineTemplate)
    .where(eq(recruitingPipelineTemplate.organizationId, ctx.organization.id))
    .orderBy(asc(recruitingPipelineTemplate.name));
  const stages = await stagesOf(ctx, rows.map(row => row.id));
  return rows
    .map(row => viewOf(row, stages.get(row.id) ?? []))
    .sort((a, b) => Number(b.active) - Number(a.active));
}

/** One template with its stages; `not_found` when it is not this Organization's. */
export async function pipelineTemplate(ctx: OperationContext, id: Id): Promise<PipelineTemplateView> {
  const [row] = await ctx.tx.select().from(recruitingPipelineTemplate)
    .where(and(eq(recruitingPipelineTemplate.organizationId, ctx.organization.id), eq(recruitingPipelineTemplate.id, id)));
  if (!row) throw notFound('pipeline_template');
  return viewOf(row, (await stagesOf(ctx, [row.id])).get(row.id) ?? []);
}

/** The stage lines of a pipeline, checked: the template's and an Opening's own stages come here. */
export function checkedStages(stages: readonly TemplateStageInput[]): TemplateStageView[] {
  const lines = stages.map(stage => ({ kind: stage.kind, name: stage.name.trim(), expectedDays: stage.expectedDays ?? null }));
  for (const [index, stage] of lines.entries()) {
    if (!(STAGE_KINDS as readonly string[]).includes(stage.kind)) throw refuse('invalid_input', 'stage_kind_unknown', ['stages', String(index), 'kind']);
    if (stage.expectedDays !== null && !(Number.isInteger(stage.expectedDays) && stage.expectedDays >= 1 && stage.expectedDays <= 365)) {
      throw refuse('invalid_input', 'expected_days_invalid', ['stages', String(index), 'expectedDays']);
    }
  }
  const problem = stageProblem(lines);
  if (problem) throw refuse('invalid_input', problem.rule, problem.index === null ? ['stages'] : ['stages', String(problem.index), 'name']);
  return lines;
}

/** Writes a template and its stages with the audit event; the command and the demo come here. */
export async function writePipelineTemplate(ctx: CommandContext, input: PipelineTemplateInput & { readonly newId?: Id }): Promise<PipelineTemplateView> {
  const name = text(input.name);
  if (name === null || name.length > 120) throw refuse('invalid_input', 'template_name_required', ['name']);
  const stages = checkedStages(input.stages);
  const of = ctx.organization.id;
  let row: TemplateRow;
  if (input.id) {
    const [existing] = await ctx.tx.select().from(recruitingPipelineTemplate)
      .where(and(eq(recruitingPipelineTemplate.organizationId, of), eq(recruitingPipelineTemplate.id, input.id))).for('update');
    if (!existing) throw notFound('pipeline_template');
    ctx.expectVersion(existing.version);
    [row] = await ctx.tx.update(recruitingPipelineTemplate)
      .set({ name, description: text(input.description), active: input.active ?? existing.active, version: existing.version + 1 })
      .where(and(eq(recruitingPipelineTemplate.organizationId, of), eq(recruitingPipelineTemplate.id, existing.id))).returning() as [TemplateRow];
    await ctx.tx.delete(recruitingPipelineTemplateStage)
      .where(and(eq(recruitingPipelineTemplateStage.organizationId, of), eq(recruitingPipelineTemplateStage.templateId, existing.id)));
  }
  else {
    [row] = await ctx.tx.insert(recruitingPipelineTemplate).values({
      organizationId: of,
      ...(input.newId ? { id: input.newId } : {}),
      name,
      description: text(input.description),
      active: input.active ?? true,
    }).returning() as [TemplateRow];
  }
  const written = await ctx.tx.insert(recruitingPipelineTemplateStage).values(stages.map((stage, ordinal) => ({
    organizationId: of,
    templateId: row.id,
    kind: stage.kind,
    name: stage.name,
    ordinal,
    expectedDays: stage.expectedDays,
  }))).returning({ id: recruitingPipelineTemplateStage.id, kind: recruitingPipelineTemplateStage.kind, name: recruitingPipelineTemplateStage.name });
  await recordAuditEvent(ctx, {
    action: input.id ? 'recruiting.pipeline_template.changed' : 'recruiting.pipeline_template.created',
    subject: { kind: pipelineTemplateKind, id: row.id },
    changes: [
      { table: recruitingPipelineTemplate, id: row.id, fields: [{ column: recruitingPipelineTemplate.name, to: name }, recruitingPipelineTemplate.description, { column: recruitingPipelineTemplate.active, to: row.active }] },
      ...written.map(stage => ({ table: recruitingPipelineTemplateStage, id: stage.id, fields: [{ column: recruitingPipelineTemplateStage.kind, to: stage.kind }, { column: recruitingPipelineTemplateStage.name, to: stage.name }] })),
    ],
  });
  return viewOf(row, stages);
}

/** Creates or changes a Pipeline Template (`huvela.recruiting.configure`); an edit sends the version last read. */
export const savePipelineTemplate = defineCommand('recruiting.savePipelineTemplate', async (ctx, input: PipelineTemplateInput): Promise<PipelineTemplateView> => {
  if (!ctx.can(RECRUITING_CONFIGURE)) throw noPermission(RECRUITING_CONFIGURE);
  return writePipelineTemplate(ctx, input);
});
