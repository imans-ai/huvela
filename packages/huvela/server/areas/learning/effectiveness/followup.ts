import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { linkedUsersOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type OperationContext, defineCommand } from '../../../kernel/http';
import { Id, defineSubjectKind, deterministicId } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { activeOnly } from '../../../kernel/privacy';
import { admitRespondent, openCollection, publishQuestionnaire } from '../../../kernel/questionnaire';
import { defineWorkKind, schedule } from '../../../kernel/scheduler';
import { Instant, LocalDate, LocalTime, TimeZone } from '../../../kernel/time';
import { refuse, trainingRecordKind } from '../catalogue/access';
import { dateOf, org } from '../delivery/assignments';
import { learningTrainingRecord as r } from '../records/schema';
import { effectsActivity } from './privacy';
import { learningEffectivenessSettings as s, learningFollowup as f } from './schema';

export const followupKind = defineSubjectKind('learning_followup');
const settingsKind = defineSubjectKind('learning_effectiveness_settings');
export const effectivenessKinds = [followupKind, settingsKind] as const;
export const followupDue = defineWorkKind('learning.followupDue', z.object({ id: Id.schema }));
const utc = TimeZone.parse('UTC');

async function settings(ctx: OperationContext) {
  const [row] = await ctx.tx.select().from(s).where(org(ctx, s));
  return row;
}

export const saveFollowupDays = defineCommand('learning.saveFollowupDays', async (ctx, input: { days: number }) => {
  if (!ctx.can('huvela.learning.configure')) refuse('learning_configure', 'no_access');
  const days = z.number().int().min(30).max(90).parse(input.days);
  const previous = await settings(ctx);
  ctx.expectVersion(previous?.version ?? 0);
  const [row] = (previous
    ? await ctx.tx.update(s).set({ followupDays: days, version: previous.version + 1 }).where(and(org(ctx, s), eq(s.version, previous.version))).returning()
    : await ctx.tx.insert(s).values({ organizationId: ctx.organization.id, followupDays: days }).onConflictDoNothing().returning());
  if (!row) refuse('learning_followup_settings_changed');
  await recordAuditEvent(ctx, { action: 'learning.followup.configured', subject: { kind: settingsKind, id: row.id } });
  return row;
});

export async function effectivenessRecord(ctx: OperationContext, id: Id) {
  const [row] = await ctx.tx.select().from(r).where(and(org(ctx, r), eq(r.id, id),
    activeOnly(ctx, { activity: 'learning.training_records', person: r.personId, legalEntity: r.legalEntityId }),
    activeOnly(ctx, { activity: effectsActivity, person: r.personId, legalEntity: r.legalEntityId })));
  if (!row || !row.itemVersionId || !['completed', 'passed'].includes(row.snapshot.outcome)) return null;
  const [replacement] = await ctx.tx.select({ id: r.id }).from(r).where(and(org(ctx, r), eq(r.supersedesId, row.id)));
  return replacement ? null : { ...row, itemVersionId: row.itemVersionId };
}

export const planFollowup = defineCommand('learning.planFollowup', async (ctx, input: { trainingRecordId: Id }) => {
  if (ctx.actor.kind !== 'machine') refuse('learning_effectiveness_work', 'no_access');
  const record = await effectivenessRecord(ctx, input.trainingRecordId);
  if (record) {
    const dueOn = LocalDate.addDays(record.completedOn, (await settings(ctx))?.followupDays ?? 60);
    const [row] = await ctx.tx.insert(f).values({ organizationId: ctx.organization.id, recordId: record.id, personId: record.personId,
      relationshipId: record.relationshipId, legalEntityId: record.legalEntityId, dueOn }).onConflictDoNothing().returning();
    if (row) {
      const subject = { ...row, kind: followupKind };
      await schedule(ctx, followupDue, { subject, key: `learning:followup:${row.id}`, due: Instant.fromLocal(dueOn, LocalTime.parse('00:00'), utc), payload: { id: row.id } });
    }
  }
  await recordAuditEvent(ctx, { action: 'learning.followup.checked', subject: { kind: trainingRecordKind, id: input.trainingRecordId } });
});

export const openDueFollowup = defineCommand('learning.openDueFollowup', async (ctx, { id }: { id: Id }) => {
  if (ctx.actor.kind !== 'machine') refuse('learning_effectiveness_work', 'no_access');
  const [row] = await ctx.tx.select().from(f).where(and(org(ctx, f), eq(f.id, id), isNull(f.collectionId))).for('update');
  if (row && row.dueOn <= dateOf(ctx) && await effectivenessRecord(ctx, row.recordId)) {
    const manager = await people(ctx).managerOf(ctx, { relationshipId: row.relationshipId, on: dateOf(ctx) });
    const managerFacts = manager.relationshipId ? await people(ctx).employment(ctx, { relationshipId: manager.relationshipId }) : null;
    const participants = [...new Set([row.personId, ...(managerFacts ? [managerFacts.personId] : [])])];
    const users = await linkedUsersOf(ctx, participants);
    const { versionId } = await publishQuestionnaire(ctx, { definition: { key: `learning.followup_${deterministicId(id, 'questionnaire').replaceAll('-', '')}`,
      title: { 'en': 'Training follow-up', 'pt-br': 'Acompanhamento do treinamento', 'es': 'Seguimiento de la formación' }, items: [{
        id: 'application', type: 'single_choice', text: { 'en': 'Was the training applied in practice?', 'pt-br': 'O treinamento foi aplicado na prática?', 'es': '¿Se aplicó la formación en la práctica?' },
        options: [
          { id: 'yes', text: { 'en': 'Yes', 'pt-br': 'Sim', 'es': 'Sí' } },
          { id: 'no', text: { 'en': 'No', 'pt-br': 'Não', 'es': 'No' } },
          { id: 'not_observed', text: { 'en': 'Not observed', 'pt-br': 'Não observado', 'es': 'No observado' } },
        ], required: true,
      }] } });
    const collection = await openCollection(ctx, { versionId, identityMode: 'identified', dataClass: 'development' });
    for (const personId of participants) {
      await admitRespondent(ctx, { collectionId: collection.id, respondent: { personId, userId: users.get(personId) }, about: { kind: followupKind, id: row.id } });
    }
    await ctx.tx.update(f).set({ collectionId: collection.id, version: row.version + 1 }).where(and(org(ctx, f), eq(f.id, id)));
  }
  await recordAuditEvent(ctx, { action: 'learning.followup.due', subject: { kind: followupKind, id } });
});
