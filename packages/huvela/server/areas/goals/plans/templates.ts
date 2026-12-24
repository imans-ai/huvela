/** Versioned Organization templates and independent draft batches. */
import { and, eq, gt, isNull, lte, or } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, defineSubjectKind } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { activeLinks, writeLink } from '../alignment/links';
import { cycleToday, requireCycle } from '../cycles/cycles';
import { GOALS_CONFIGURE, notFound, refuse, requirePermission } from '../cycles/kinds';
import type { GoalOwner } from '../cycles/scope';
import { measure } from '../updates/measures';
import { snapshotOf } from './definitions';
import type { DefinitionInput, KeyResultInput } from './domain/definition';
import { checkedDefinition, requireGoalsUser, writeAudience, writeDraft } from './goals';
import { goalsBatch, goalsContributor, goalsTemplate, goalsTemplateVersion } from './schema';
import { lockSourceGraph } from './sources';
import { visibleGoals } from './visibility';

export const templateKind = defineSubjectKind('goal_template');
export const batchKind = defineSubjectKind('goal_batch');

export type TemplateLine = Pick<KeyResultInput, 'title' | 'kind' | 'direction' | 'unitLabel' | 'currency' | 'bound' | 'observationCadence'> & {
  readonly milestones?: readonly { readonly title: string }[];
};
export type TemplateDefinition = Pick<DefinitionInput, 'title' | 'description' | 'ambition'> & { readonly keyResults?: readonly TemplateLine[] };

function templateDefinition(input: TemplateDefinition): TemplateDefinition {
  const date = LocalDate.parse('2000-01-01');
  const keyResults = input.keyResults?.map(({ title, kind, direction, unitLabel, currency, bound, observationCadence, milestones }) => ({
    title, kind, direction, unitLabel, currency, bound, observationCadence, milestones: milestones?.map(({ title }) => ({ title })),
  }));
  const checked = checkedDefinition({ title: input.title, description: input.description, ambition: input.ambition, keyResults }, { startsOn: date, endsOn: date }, true);
  return {
    title: checked.title, description: checked.description, ambition: checked.ambition,
    keyResults: checked.keyResults.map(({ title, kind, direction, unitLabel, currency, bound, observationCadence, milestones }) => ({
      title, kind, direction, unitLabel, currency, bound, observationCadence, milestones: milestones.map(({ title }) => ({ title })),
    })),
  };
}

const missingTemplate = () => new HuvelaError('not_found', { params: { subject: 'goal_template' } });

export async function writeTemplate(ctx: CommandContext, input: TemplateDefinition & { id?: Id }, seedId?: Id) {
  const definition = templateDefinition(input);
  const organizationId = ctx.organization.id;
  let id: Id;
  let version = 1;
  if (input.id) {
    const [row] = await ctx.tx.select().from(goalsTemplate).where(and(eq(goalsTemplate.organizationId, organizationId), eq(goalsTemplate.id, input.id))).for('update');
    if (!row) throw missingTemplate();
    ctx.expectVersion(row.version);
    id = row.id;
    version = row.version + 1;
    await ctx.tx.update(goalsTemplate).set({ version }).where(eq(goalsTemplate.id, id));
  }
  else {
    const [row] = await ctx.tx.insert(goalsTemplate).values({ id: seedId, organizationId }).returning();
    id = row!.id;
  }
  const [saved] = await ctx.tx.insert(goalsTemplateVersion).values({ organizationId, templateId: id, version, definition }).returning();
  await recordAuditEvent(ctx, {
    action: 'goals.template.saved', subject: { kind: templateKind, id },
    changes: [{ table: goalsTemplate, id, fields: [goalsTemplate.version] }, { table: goalsTemplateVersion, id: saved!.id, fields: [goalsTemplateVersion.definition] }],
  });
  return { id, version, versionId: saved!.id, ...definition };
}

export const saveTemplate = defineCommand('goals.saveTemplate', (ctx, input: TemplateDefinition & { id?: Id }) => {
  requirePermission(ctx, GOALS_CONFIGURE);
  return writeTemplate(ctx, input);
});

export function currentTemplates(ctx: OperationContext, id?: Id) {
  return ctx.tx.select({ id: goalsTemplate.id, version: goalsTemplate.version, versionId: goalsTemplateVersion.id, definition: goalsTemplateVersion.definition })
    .from(goalsTemplate).innerJoin(goalsTemplateVersion, and(eq(goalsTemplateVersion.organizationId, goalsTemplate.organizationId), eq(goalsTemplateVersion.templateId, goalsTemplate.id), eq(goalsTemplateVersion.version, goalsTemplate.version)))
    .where(and(eq(goalsTemplate.organizationId, ctx.organization.id), id ? eq(goalsTemplate.id, id) : undefined)).orderBy(goalsTemplate.id);
}

export const listTemplates = defineQuery('goals.listTemplates', async (ctx, _input: Record<string, never>) => {
  if (!ctx.can(GOALS_CONFIGURE)) requireGoalsUser(ctx);
  return currentTemplates(ctx);
});

type BatchOwner = GoalOwner & { readonly accountableRelationshipId?: Id };
export interface DraftGoalsInput {
  readonly from: { readonly templateId: Id } | { readonly goalId: Id; readonly as: 'child' | 'copy' | 'successor' };
  readonly owners: readonly BatchOwner[];
  readonly cycleId: Id;
}

export async function writeBatch(ctx: CommandContext, cycleId: Id, templateVersionId: Id | null, id?: Id) {
  const [batch] = await ctx.tx.insert(goalsBatch).values({ id, organizationId: ctx.organization.id, cycleId, templateVersionId }).returning();
  await recordAuditEvent(ctx, {
    action: 'goals.batch.drafted', subject: { kind: batchKind, id: batch!.id },
    changes: [{ table: goalsBatch, id: batch!.id, fields: [goalsBatch.cycleId, goalsBatch.templateVersionId] }],
  });
  return batch!.id;
}

export const draftGoals = defineCommand('goals.draftGoals', async (ctx, input: DraftGoalsInput): Promise<Id> => {
  requireGoalsUser(ctx);
  const ownerKeys = input.owners.map(owner => owner.kind === 'organization' ? owner.kind : owner.kind === 'org_unit' ? owner.unitId : owner.relationshipId);
  if (ownerKeys.length === 0 || ownerKeys.length > 100 || new Set(ownerKeys).size !== ownerKeys.length) throw refuse('invalid_input', 'batch_owners', ['owners']);
  await lockSourceGraph(ctx);
  const cycle = await requireCycle(ctx, input.cycleId);
  const from = input.from;
  if ('templateId' in from) {
    const [template] = await currentTemplates(ctx, from.templateId);
    if (!template) throw missingTemplate();
    const batchId = await writeBatch(ctx, cycle.id, template.versionId);
    for (const owner of input.owners) {
      await writeDraft(ctx, { cycleId: cycle.id, owner, accountableRelationshipId: owner.accountableRelationshipId, batchId, definition: template.definition }, { template: true });
    }
    return batchId;
  }
  const [source] = await visibleGoals(ctx, { kind: 'goal', goalId: from.goalId });
  if (!source || source.view !== 'full' || source.row.visibility === 'confidential') throw notFound('goal');
  const prior = await snapshotOf(ctx, source.row);
  const successor = from.as === 'successor';
  const measures = successor ? (await measure(ctx, [source.row])).measures.get(source.row.id) : null;
  const links = successor ? (await activeLinks(ctx)).filter(link => link.sourceGoalId === source.row.id) : [];
  const targets = links.length > 0 ? await visibleGoals(ctx, { kind: 'goals', goalIds: links.map(link => link.targetGoalId) }) : [];
  const on = cycleToday(ctx, cycle);
  const contributors = successor
    ? await ctx.tx.select().from(goalsContributor).where(and(
        eq(goalsContributor.organizationId, ctx.organization.id), eq(goalsContributor.goalId, source.row.id),
        lte(goalsContributor.validFrom, on), or(isNull(goalsContributor.validTo), gt(goalsContributor.validTo, on)),
      ))
    : [];
  const batchId = await writeBatch(ctx, cycle.id, null);
  for (const owner of input.owners) {
    const row = await writeDraft(ctx, {
      cycleId: cycle.id, owner, batchId, predecessorGoalId: successor ? source.row.id : undefined,
      accountableRelationshipId: owner.accountableRelationshipId,
      visibility: source.row.visibility === 'restricted' ? 'restricted' : undefined,
      definition: {
        title: prior.title, description: prior.description, ambition: prior.ambition,
        keyResults: prior.keyResults.map((line) => {
          const latest = line.id ? measures?.readingsOf(line.id as Id).at(-1)?.value : null;
          const startValue = latest != null && line.targetValue != null ? latest : line.startValue;
          const direction = startValue != null && line.targetValue != null && Number(startValue) !== Number(line.targetValue)
            ? (Number(startValue) < Number(line.targetValue) ? 'increase' : 'decrease')
            : line.direction;
          return { ...line, id: null, direction, startValue, targetValue: startValue !== null && Number(startValue) === Number(line.targetValue) && line.targetValue !== null ? null : line.targetValue, milestones: line.milestones.map(({ title, weight }) => ({ title, weight })) };
        }),
      },
    }, { template: true });
    if (from.as === 'child') await writeLink(ctx, { goalId: row.id, targetGoalId: source.row.id, kind: 'contributes_to', primary: true });
    if (contributors.length > 0) {
      await writeAudience(ctx, { goalId: row.id, contributors: contributors.flatMap((member): ({ relationshipId: Id } | { unitId: Id })[] => {
        if (member.relationshipId && member.relationshipId !== row.ownerRelationshipId) return [{ relationshipId: member.relationshipId }];
        return member.unitId ? [{ unitId: member.unitId }] : [];
      }) });
    }
    for (const link of links) {
      const target = targets.find(({ row }) => row.id === link.targetGoalId)?.row;
      if (!target || target.state !== 'active' || target.visibility === 'confidential') continue;
      if (link.kind === 'contributes_to' && target.cycleId !== cycle.id) {
        const parent = await requireCycle(ctx, target.cycleId);
        if (parent.startsOn > cycle.startsOn || parent.endsOn < cycle.endsOn) continue;
      }
      await writeLink(ctx, { goalId: row.id, targetGoalId: target.id, kind: link.kind, primary: link.primary, targetKeyResultId: link.targetKeyResultId });
    }
  }
  return batchId;
});
