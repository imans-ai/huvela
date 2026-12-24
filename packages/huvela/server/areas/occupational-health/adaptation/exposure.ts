import { and, eq } from 'drizzle-orm';
import { capability, portFor } from '../../../kernel/country';
import { defineCommand, defineQuery, type CommandContext, type OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import type { LocalDate } from '../../../kernel/time';
import { exposureOf, recordExclusion, unhealthyExposureGroups } from '../../safety';
import { occupationalProtectionWindow } from '../../time-off';
import { mayRead, readingDay, refuse, tenant, writeAccess } from '../exams/store';
import { anchors, insertPlan, MANAGE_ADAPTATION, restrictionRows } from './operations';
import { adaptationRules } from './ports';
import { adaptationPlan } from './schema';

type OnDate = { relationshipId: Id; date: LocalDate };
async function restrictionConflicts(ctx: OperationContext, input: OnDate) {
  const restrictions = await restrictionRows(ctx, input.relationshipId, input.date);
  if (!restrictions.some(row => row.hazardCodes.length)) return [];
  const exposure = await exposureOf(ctx, input);
  return exposure.assignments.flatMap(assignment => restrictions
    .filter(row => assignment.hazards.some(hazard => row.hazardCodes.includes(hazard.code)))
    .map(row => ({ restrictionId: row.id, groupId: assignment.groupId, until: row.until, code: 'restriction_exposure_conflict' as const })));
}

export const exposureConflicts = defineQuery('occupational-health.exposureConflicts', async (ctx, input: OnDate) => {
  const subject = await anchors(ctx, input.relationshipId, input.date);
  if (!await mayRead(ctx, subject, MANAGE_ADAPTATION)) return [];
  return restrictionConflicts(ctx, input);
});

export const resolveExposureConflict = defineCommand('occupational-health.resolveExposureConflict', async (ctx, input: OnDate & { restrictionId: Id; groupId: Id }) => {
  await writeAccess(ctx, MANAGE_ADAPTATION, await anchors(ctx, input.relationshipId, input.date));
  const match = (await restrictionConflicts(ctx, input)).find(row => row.restrictionId === input.restrictionId && row.groupId === input.groupId);
  if (!match) refuse('restriction_exposure_conflict', 'not_found');
  return recordExclusion(ctx, { relationshipId: input.relationshipId, groupId: match.groupId, from: input.date, to: match.until, basis: 'occupational_health_instruction' });
});

export async function onProtectedCondition(ctx: CommandContext, input: { relationshipId: Id; legalEntityId: Id }) {
  const date = readingDay(ctx);
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  if (capability(entity, adaptationRules, date).level === 'unsupported') return;
  const policy = portFor(entity, adaptationRules, date);
  const window = await occupationalProtectionWindow(ctx, { relationshipId: input.relationshipId, date });
  if (!window) return;
  const groups = await unhealthyExposureGroups(ctx, { relationshipId: input.relationshipId, date });
  if (!policy.conflicts({ protectedCondition: true, unhealthyWork: groups.length > 0 })) return;
  const subject = await anchors(ctx, input.relationshipId, date);
  const [existing] = await ctx.tx.select().from(adaptationPlan).where(and(tenant(ctx, adaptationPlan), eq(adaptationPlan.relationshipId, input.relationshipId), eq(adaptationPlan.origin, 'protected_condition'), eq(adaptationPlan.state, 'open'))).limit(1);
  if (!existing) await insertPlan(ctx, subject, { relationshipId: input.relationshipId, from: date, origin: 'protected_condition' });
  for (const groupId of groups) {
    await recordExclusion(ctx, { relationshipId: input.relationshipId, from: date, groupId, to: window.until, basis: 'occupational_health_instruction' });
  }
}
