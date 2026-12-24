import { z } from 'zod';
import { structuralGrantHolders } from '../../../kernel/access';
import type { AgendaSourceDefinition } from '../../../kernel/agenda';
import { defineCommand, type OperationContext } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { defineNotificationType, emit } from '../../../kernel/notifications';
import { people, relationshipFacts } from '../../../kernel/people-port';
import { defineWorkKind, schedule, type WorkHandler } from '../../../kernel/scheduler';
import { Instant, LocalDate, LocalTime, TimeZone } from '../../../kernel/time';
import { relationshipKind } from '../../people';
import { holdingEvidence, countsFor } from '../certifications/holdings';
import { learningCompliance } from '../certifications/policies';
import { auditDeliveryRun } from '../delivery/assignments';
import { evaluateCompliance, evidenceInOrder } from './reads';

const titleKey = 'huvela.learning.compliance_view.reminder';
const page = '/huvela/learning/compliance';
const utc = TimeZone.parse('UTC');
const today = (ctx: OperationContext) => Instant.inZone(ctx.clock.now(), utc).date;

async function deadlines(ctx: OperationContext, date: LocalDate, entities?: readonly Id[]) {
  if (entities?.length === 0) return [];
  const facts = await relationshipFacts(ctx, { on: date, predicates: entities ? [{ kind: 'legal_entity', values: [...entities] }] : [] });
  const byId = new Map(facts.map(fact => [fact.relationshipId, fact]));
  const rows = await evaluateCompliance(ctx, facts, date);
  const evidence = await holdingEvidence(ctx, facts.map(fact => fact.personId), date);
  return [...rows.flatMap((row) => {
    const fact = byId.get(row.relationshipId)!;
    return !evidenceInOrder(row.status) && row.status !== 'exempt' && row.status !== 'unknown'
      ? [{ fact, code: row.certificationCode, due: row.due, kind: 'due' as const, statutory: row.sources.some(entry => entry.key === 'safety') }]
      : [];
  }), ...facts.flatMap((fact) => {
    const applicable = evidence.filter(row => row.personId === fact.personId && countsFor(row, fact) && row.state === 'active' && row.until && row.until >= date);
    const current = [...new Map(applicable.reverse().map(row => [row.certificationCode, row])).values()];
    return current.flatMap(row => row.until ? [{ fact, code: row.certificationCode, due: row.until, kind: 'expiry' as const, statutory: row.datasetVersion !== null }] : []);
  })];
}

export const trainingAgenda: AgendaSourceDefinition = {
  code: 'learning.training_due', area: 'learning', families: ['learning'], authoritative: true,
  async items(ctx, input) {
    const rows = await deadlines(ctx, input.from, input.legalEntityIds);
    return { status: 'answered', items: rows.filter(row => row.due >= input.from && row.due <= input.to).map(({ fact, code, due, kind, statutory }) => ({
      key: `learning.${kind}:${fact.relationshipId}:${code}:${due}`, family: 'learning', kind: 'deadline', titleKey, legalEntityId: fact.legalEntityId,
      subject: { kind: 'employment_relationship', id: fact.relationshipId, personId: fact.personId, relationshipId: fact.relationshipId },
      due, explanation: { ruleKey: titleKey }, completion: 'open', evidence: null, link: page, dataClass: 'development', statutory,
    })) };
  },
};

export const trainingReminder = defineNotificationType({ key: 'learning.training_due', labelKey: titleKey, titleKey, channels: ['in_app'], mandatory: false,
  sensitivity: 'sensitive', params: { dueOn: null }, link: () => page,
});
export const trainingEscalation = defineNotificationType({ key: 'learning.training_overdue', labelKey: titleKey, titleKey, channels: ['in_app'], mandatory: false,
  sensitivity: 'sensitive', params: { dueOn: null }, capability: learningCompliance, link: () => page,
});
export const trainingReminderWork = defineWorkKind('learning.trainingDue', z.object({ relationshipId: Id.schema, code: z.string(), due: LocalDate.schema, kind: z.enum(['expiry', 'due']), offset: z.number().int() }));

export const discoverTrainingReminders = defineCommand('learning.discoverTrainingReminders', async (ctx, _: undefined) => {
  const date = today(ctx);
  const offsets = { expiry: [60, 30, 0], due: [0, -7] };
  for (const { fact, code, due, kind } of await deadlines(ctx, date)) {
    for (const offset of offsets[kind]) {
      const on = LocalDate.addDays(due, -offset);
      if (on !== date) continue;
      await schedule(ctx, trainingReminderWork, { subject: { kind: relationshipKind, id: fact.relationshipId },
        key: `${kind}:${code}:${due}:${offset}`, due: Instant.fromLocal(on, LocalTime.parse('00:00'), utc), payload: { relationshipId: fact.relationshipId, code, due, kind, offset },
      });
    }
  }
  await auditDeliveryRun(ctx, 'learning.reminders.discovered');
});

export const sendTrainingReminder: WorkHandler<z.output<typeof trainingReminderWork.payload>> = async (ctx, { id, payload }) => {
  const date = today(ctx);
  const [fact] = await relationshipFacts(ctx, { relationshipIds: [payload.relationshipId], on: date });
  if (!fact) return;
  const [row] = await evaluateCompliance(ctx, [fact], date, [payload.code]);
  if (!row || row.status === 'unknown' || (payload.kind === 'expiry' ? row.validUntil !== payload.due : row.due !== payload.due || evidenceInOrder(row.status) || row.status === 'exempt')) return;
  const subject = { kind: 'employment_relationship', id: fact.relationshipId, personId: fact.personId, relationshipId: fact.relationshipId, legalEntityId: fact.legalEntityId };
  if (payload.offset < 0) {
    const holders = await structuralGrantHolders(ctx, [learningCompliance]);
    const unitId = Id.schema.safeParse(fact.unitId).data;
    const recipients = [...holders].flatMap(([userId, capabilities]) => capabilities.get(learningCompliance)?.some(scope =>
      (scope.legalEntityIds === null || scope.legalEntityIds.includes(fact.legalEntityId)) && (scope.unitIds === null || (unitId && scope.unitIds.includes(unitId))),
    )
      ? [{ userId }]
      : []);
    await emit(ctx, { type: trainingEscalation, key: id, subject, recipients, params: { dueOn: payload.due } });
    return;
  }
  const { relationshipId } = await people(ctx).managerOf(ctx, { relationshipId: fact.relationshipId, on: date });
  const [manager] = relationshipId ? await relationshipFacts(ctx, { relationshipIds: [relationshipId], on: date }) : [];
  await emit(ctx, { type: trainingReminder, key: id, subject,
    recipients: [{ personId: fact.personId }, ...(manager ? [{ personId: manager.personId }] : [])], params: { dueOn: payload.due },
  });
};
