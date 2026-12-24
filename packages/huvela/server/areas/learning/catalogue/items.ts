import { and, desc, eq } from 'drizzle-orm';
import type { z } from 'zod';
import { getExternalParty } from '../../people';
import { recordAuditEvent } from '../../../kernel/audit';
import { getDocument } from '../../../kernel/documents';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { openCollection, publishQuestionnaire } from '../../../kernel/questionnaire';
import { readPlayer } from '../records/player';
import { absent, instructorKind, itemKind, learningManage, learningView, refuse, requireLearning } from './access';
import { saveInstructorInput, saveItemInput } from './model';
import { playerContent } from './player-content';
import { pinItemCompetencies } from './ports';
import { learningInstructor, learningItem, learningItemVersion } from './schema';

export async function findItem(ctx: OperationContext, id: Id, lock = false) {
  const query = ctx.tx.select().from(learningItem).where(and(eq(learningItem.organizationId, ctx.organization.id), eq(learningItem.id, id)));
  const [row] = await (lock ? query.for('update') : query);
  return row ?? absent('learning_item');
}

export async function findVersion(ctx: OperationContext, id: Id) {
  const [row] = await ctx.tx.select().from(learningItemVersion).where(and(eq(learningItemVersion.organizationId, ctx.organization.id), eq(learningItemVersion.id, id)));
  return row ?? absent('learning_item_version');
}

export async function findInstructor(ctx: OperationContext, id: Id, lock = false) {
  const query = ctx.tx.select().from(learningInstructor).where(and(eq(learningInstructor.organizationId, ctx.organization.id), eq(learningInstructor.id, id)));
  const [row] = await (lock ? query.for('update') : query);
  return row ?? absent('learning_instructor');
}

async function checkProvider(ctx: OperationContext, id?: Id): Promise<void> {
  if (!id) return;
  const party = await getExternalParty(ctx, { partyId: id });
  if (party.archivedAt || !party.roles.includes('training_provider')) refuse('provider_not_for_training');
}

export const saveInstructor = defineCommand('learning.saveInstructor', async (ctx, input: z.input<typeof saveInstructorInput>) => {
  requireLearning(ctx, learningManage);
  const { id, personId, ...details } = saveInstructorInput.parse(input);
  await checkProvider(ctx, details.providerId);
  if (personId) {
    if (!(await people(ctx).displayNames(ctx, { personIds: [personId], purpose: 'formal' })).has(personId)) absent('person');
  }
  else if (!details.providerId) {
    refuse('external_instructor_requires_provider', 'invalid_input');
  }
  const previous = id ? await findInstructor(ctx, id, true) : null;
  if (previous) {
    ctx.expectVersion(previous.version);
    if (previous.personId !== (personId ?? null)) refuse('instructor_identity_fixed');
  }
  const values = { details, personId: personId ?? null };
  const [row] = previous
    ? await ctx.tx.update(learningInstructor).set({ ...values, version: previous.version + 1 }).where(and(eq(learningInstructor.organizationId, ctx.organization.id), eq(learningInstructor.id, previous.id))).returning()
    : await ctx.tx.insert(learningInstructor).values({ organizationId: ctx.organization.id, ...values }).returning();
  await recordAuditEvent(ctx, { action: 'learning.instructor.saved', subject: { kind: instructorKind, id: row!.id, personId } });
  return { id: row!.id, version: row!.version };
});

export const saveItem = defineCommand('learning.saveItem', async (ctx, input: z.input<typeof saveItemInput>) => {
  requireLearning(ctx, learningManage);
  const { id, code, definition } = saveItemInput.parse(input);
  const current = id ? await findItem(ctx, id, true) : null;
  if (current) {
    ctx.expectVersion(current.version);
    if (current.code !== code || current.state === 'retired') refuse('item_not_editable');
  }
  await checkProvider(ctx, definition.providerId);
  const [row] = current
    ? await ctx.tx.update(learningItem).set({ draft: definition, version: current.version + 1 }).where(and(eq(learningItem.organizationId, ctx.organization.id), eq(learningItem.id, current.id))).returning()
    : await ctx.tx.insert(learningItem).values({ organizationId: ctx.organization.id, code, draft: definition, state: 'draft' }).onConflictDoNothing().returning();
  if (!row) refuse('item_code_taken', 'invalid_input');
  await recordAuditEvent(ctx, { action: 'learning.item.saved', subject: { kind: itemKind, id: row.id } });
  return row;
});

const versionsOf = (ctx: OperationContext, itemId: Id) => ctx.tx.select().from(learningItemVersion)
  .where(and(eq(learningItemVersion.organizationId, ctx.organization.id), eq(learningItemVersion.itemId, itemId)))
  .orderBy(desc(learningItemVersion.number));

export const publishItemVersion = defineCommand('learning.publishItemVersion', async (ctx, { itemId }: { itemId: Id }) => {
  requireLearning(ctx, learningManage);
  const row = await findItem(ctx, itemId, true);
  ctx.expectVersion(row.version);
  if (row.state === 'retired' || !row.draft) refuse('no_publishable_draft');
  const draft = row.draft;
  if (draft.deliveryConstraint === 'in_person_only' && draft.distanceMinutes > 0) refuse('in_person_only');
  if (draft.technicalResponsibleId && !(await findInstructor(ctx, draft.technicalResponsibleId)).details.mayBeTechnicalResponsible) refuse('technical_responsible_not_qualified');
  if (draft.programmeOwnerId) await findInstructor(ctx, draft.programmeOwnerId);
  const [last] = await versionsOf(ctx, row.id).limit(1);
  const id = newId();
  const quizCollections: Record<string, Id> = {};
  for (const [index, activity] of draft.activities.entries()) {
    const content = playerContent(activity);
    if (content?.kind === 'document') {
      const document = await getDocument(ctx, { id: content.documentId });
      if (document.current?.id !== content.versionId || document.personId || document.relationshipId || document.subject
        || !['employment', 'development'].includes(document.dataClass)) refuse('learning_invalid_activity_document', 'invalid_input');
    }
    if (content?.kind !== 'quiz') continue;
    const text = (value: string) => ({ en: value });
    const { versionId } = await publishQuestionnaire(ctx, { definition: { key: `learning.quiz_${id.replaceAll('-', '')}_${index}`, title: text(content.title),
      items: content.questions.map(entry => ({ id: entry.id, type: 'single_choice', text: text(entry.prompt), required: true,
        options: entry.options.map(option => ({ id: option.id, text: text(option.label) })),
      })),
    } });
    quizCollections[activity.key] = (await openCollection(ctx, { versionId, identityMode: 'identified', dataClass: 'development' })).id;
  }
  const [published] = await ctx.tx.insert(learningItemVersion).values({ id, organizationId: ctx.organization.id, itemId, number: (last?.number ?? 0) + 1,
    definition: { ...draft, competencyVersionIds: await pinItemCompetencies(ctx, draft.competencyIds) }, quizCollections }).returning();
  await ctx.tx.update(learningItem).set({ state: 'published', draft: null, version: row.version + 1 }).where(and(eq(learningItem.organizationId, ctx.organization.id), eq(learningItem.id, itemId)));
  await recordAuditEvent(ctx, { action: 'learning.item.published', subject: { kind: itemKind, id: itemId },
    changes: [{ table: learningItemVersion, id: published!.id, fields: [learningItemVersion.number, learningItemVersion.definition, learningItemVersion.quizCollections] }] });
  return published!;
});

export const retireItem = defineCommand('learning.retireItem', async (ctx, { itemId }: { itemId: Id }) => {
  requireLearning(ctx, learningManage);
  const row = await findItem(ctx, itemId, true);
  ctx.expectVersion(row.version);
  if (row.state === 'retired') refuse('item_retired');
  await ctx.tx.update(learningItem).set({ state: 'retired', draft: null, version: row.version + 1 }).where(and(eq(learningItem.organizationId, ctx.organization.id), eq(learningItem.id, itemId)));
  await recordAuditEvent(ctx, { action: 'learning.item.retired', subject: { kind: itemKind, id: itemId } });
  return { id: itemId, version: row.version + 1 };
});

export const catalogue = defineQuery('learning.catalogue', async (ctx, { includeRetired = false }: { includeRetired?: boolean }) => {
  requireLearning(ctx, learningView);
  const rows = await ctx.tx.select().from(learningItem).where(eq(learningItem.organizationId, ctx.organization.id)).orderBy(learningItem.code);
  return Promise.all(rows.filter(row => includeRetired || row.state !== 'retired').map(async (row) => {
    const [last] = await versionsOf(ctx, row.id).limit(1);
    return { id: row.id, code: row.code, state: row.state, title: last ? (last.definition.discreet ? null : last.definition.title) : (row.draft?.discreet ? null : row.draft?.title ?? null), itemVersionId: last?.id ?? null };
  }));
});

export const item = defineQuery('learning.item', async (ctx, input: { itemId: Id; versionId?: Id } | { enrolmentId: Id }) => {
  if ('enrolmentId' in input) return { player: await readPlayer(ctx, input.enrolmentId), versions: [] };
  const { itemId, versionId } = input;
  requireLearning(ctx, learningView);
  const row = await findItem(ctx, itemId);
  const versions = await versionsOf(ctx, itemId);
  if (versionId && !versions.some(v => v.id === versionId)) absent('learning_item_version');
  return {
    ...row,
    draft: ctx.can(learningManage) ? row.draft : null,
    versions: versions.filter(v => !versionId || v.id === versionId).map(({ id, itemId, number, organizationId, createdAt, definition }) => ({ id, itemId, number, organizationId, createdAt,
      definition: definition.discreet && !ctx.can(learningManage)
        ? null
        : ctx.can(learningManage)
          ? definition
          : {
              ...definition, activities: definition.activities.map(activity => activity.kind === 'quiz' ? { ...activity, parameters: {} } : activity),
            },
    })),
  };
});
