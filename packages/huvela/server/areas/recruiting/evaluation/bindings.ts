import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { packFor } from '../../../kernel/country';
import { type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import { groupErrors } from '../configuration/errors';
import { isLive } from '../openings/domain/model';
import { openingKind } from '../openings/kinds';
import { type OpeningRow, liveCriteria, liveStages, managedOpening, touchOpening } from '../openings/openings';
import { type StageKitBinding, recruitingOpeningStage } from '../openings/schema';
import { type KitVersionRow, findKit, kitVersionsById } from './kits';

const { refuse } = groupErrors('evaluation');

export interface CriterionBinding {
  readonly questionId: string;
  readonly criterionId: Id;
  readonly name: string;
  readonly description: string | null;
}

/** Resolve exactly the rated items, with all criteria still active in this Opening. */
export async function resolveBinding(ctx: OperationContext, opening: OpeningRow, binding: StageKitBinding): Promise<{
  version: KitVersionRow;
  criteria: readonly CriterionBinding[];
}> {
  const version = (await kitVersionsById(ctx, [binding.kitVersionId])).get(binding.kitVersionId);
  if (!version || !(await findKit(ctx, version.kitId)).active) throw refuse('invalid_input', 'kit_inactive', ['kitVersionId']);
  const { country } = await getLegalEntity(ctx, { id: opening.legalEntityId });
  if (version.publication?.pack !== packFor({ country }).code) throw refuse('invalid_input', 'kit_checklist_not_for_opening', ['kitVersionId']);
  const rated = version.questions.filter(item => !item.retired && item.kind === 'rating');
  const mapped = new Map(binding.criteria.map(item => [item.questionId, item.criterionId]));
  if (rated.length !== binding.criteria.length || rated.length !== mapped.size || rated.some(item => !mapped.has(item.id))) {
    throw refuse('invalid_input', 'kit_criteria_invalid', ['criteria']);
  }
  const active = new Map((await liveCriteria(ctx, [opening.id])).map(item => [item.id, item]));
  const criteria = rated.map((item) => {
    const id = mapped.get(item.id);
    const criterion = id ? active.get(id) : undefined;
    if (!criterion) throw refuse('invalid_input', 'kit_criterion_not_active', ['criteria']);
    return { questionId: item.id, criterionId: criterion.id, name: criterion.name, description: criterion.description };
  });
  return { version, criteria };
}

export const bindInterviewKit = defineCommand('recruiting.bindInterviewKit', async (ctx, input: StageKitBinding & { id: Id; stageId: Id }) => {
  const opening = await managedOpening(ctx, input.id);
  if (!isLive(opening.state)) throw refuse('domain_rule_violated', 'opening_not_live');
  const stage = (await liveStages(ctx, [opening.id])).find(item => item.id === input.stageId);
  if (!stage) throw refuse('invalid_input', 'stage_not_of_opening', ['stageId']);
  const binding = { kitVersionId: input.kitVersionId, criteria: input.criteria };
  const { version } = await resolveBinding(ctx, opening, binding);
  await ctx.tx.update(recruitingOpeningStage).set({ kitBinding: binding }).where(and(
    eq(recruitingOpeningStage.organizationId, ctx.organization.id), eq(recruitingOpeningStage.id, stage.id),
  ));
  const updated = await touchOpening(ctx, opening);
  await recordAuditEvent(ctx, {
    action: 'recruiting.opening.stage_kit_bound',
    subject: { kind: openingKind, id: opening.id, legalEntityId: opening.legalEntityId },
    changes: [{ table: recruitingOpeningStage, id: stage.id, fields: [{ column: recruitingOpeningStage.kitBinding, from: stage.kitBinding ? JSON.stringify(stage.kitBinding) : null, to: JSON.stringify(binding) }] }],
  });
  return { id: opening.id, version: updated.version, kitVersionId: version.id };
});
