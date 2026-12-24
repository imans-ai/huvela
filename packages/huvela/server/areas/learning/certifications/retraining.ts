import { z } from 'zod';
import { authorize } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { defineEventType, publish } from '../../../kernel/outbox';
import { LocalDate } from '../../../kernel/time';
import { learningManage, refuse, requireLearning } from '../catalogue/access';
import { certificationCode } from './model';
import { policiesOn, retrainingKind, statutoryCode, statutoryOn } from './policies';
import { relationshipAt } from './recognitions';
import { learningRetraining, retrainingReasons } from './schema';

const input = z.object({ certificationCode, scope: z.object({ kind: z.enum(['relationship', 'person', 'establishment', 'unit', 'work_location']), id: Id.schema }),
  reason: z.enum(retrainingReasons), sourceRef: z.string().trim().min(1).max(200), from: LocalDate.schema, due: LocalDate.schema });
type Trigger = z.output<typeof input>;
const raised = defineEventType('learning.retraining.raised.v1', z.object({ triggerId: Id.schema, certificationCode }));

async function insert(ctx: CommandContext, trigger: Trigger, personId?: Id) {
  const [row] = await ctx.tx.insert(learningRetraining).values({ organizationId: ctx.organization.id, ...trigger, personId }).onConflictDoNothing().returning();
  if (!row) return;
  const subject = { kind: retrainingKind, id: row.id, personId, relationshipId: row.scope.kind === 'relationship' ? row.scope.id : undefined };
  await recordAuditEvent(ctx, { action: 'learning.retraining.raised', subject });
  await publish(ctx, raised, { subject, data: { triggerId: row.id, certificationCode: row.certificationCode } });
  return row;
}

export const raiseRetraining = defineCommand('learning.raiseRetraining', async (ctx, raw: z.input<typeof input>) => {
  requireLearning(ctx, learningManage);
  const trigger = input.parse(raw);
  if (trigger.due < trigger.from) refuse('retraining_due_before_trigger', 'invalid_input');
  if (!(await policiesOn(ctx, trigger.from)).has(trigger.certificationCode) && !statutoryCode(trigger.certificationCode)) refuse('unknown_certification');
  const subject = trigger.scope.kind === 'relationship' ? await relationshipAt(ctx, trigger.scope.id, trigger.from) : null;
  if (subject || trigger.scope.kind === 'person') await authorize(ctx, { capability: learningManage, subject: subject ?? { personId: trigger.scope.id }, classes: ['development'] });
  const row = await insert(ctx, trigger, subject?.personId ?? (trigger.scope.kind === 'person' ? trigger.scope.id : undefined));
  if (!row) refuse('retraining_already_raised');
  return row;
});

export async function reactToTrainingTrigger(ctx: CommandContext, event: { relationshipId: Id; date: LocalDate; sourceRef: string; absenceDays?: number; movementType?: string }) {
  const holder = await relationshipAt(ctx, event.relationshipId, event.date);
  const reason = event.absenceDays === undefined ? 'activity_change' : 'absence_return';
  const matches = (policy: { absenceDays?: number | null; movementTypes: string[] }) => event.absenceDays !== undefined
    ? policy.absenceDays != null && event.absenceDays > policy.absenceDays
    : event.movementType !== undefined && policy.movementTypes.includes(event.movementType);
  const codes = [...(await policiesOn(ctx, event.date)).values()].filter(row => matches(row.policy)).map(row => row.code);
  const statutory = await statutoryOn(ctx, holder.legalEntityId, event.date);
  if (statutory.status === 'found' && statutory.content.review === 'reviewed') {
    for (const [code, policy] of Object.entries(statutory.content.certifications)) if (matches(policy)) codes.push(code);
  }
  for (const certificationCode of codes) await insert(ctx, { certificationCode, scope: { kind: 'relationship', id: event.relationshipId }, reason,
    sourceRef: event.sourceRef, from: event.date, due: event.date }, holder.personId);
}
