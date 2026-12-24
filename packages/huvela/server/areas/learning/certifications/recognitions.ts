import { and, desc, eq, getTableColumns } from 'drizzle-orm';
import { z } from 'zod';
import { authorize, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { getDocument, requireSignersFor, storeDocumentFor } from '../../../kernel/documents';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { people, relationshipFacts } from '../../../kernel/people-port';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { absent, learningManage, refuse } from '../catalogue/access';
import { findItem } from '../catalogue/items';
import { certificationTerms, grantHolding } from './holdings';
import { certificationCode } from './model';
import { learningRecognise, recognitionKind } from './policies';
import { learningRecognition as t } from './schema';

const proposal = z.object({ relationshipId: Id.schema, certificationCode, completedOn: LocalDate.schema,
  reusedDates: z.array(LocalDate.schema).max(100).default([]), note: z.string().trim().min(1).max(5000), minutes: z.number().int().positive(),
  documentIds: z.array(Id.schema).max(20).default([]), statedUntil: LocalDate.schema.optional(), complementItemId: Id.schema.optional(), proposedOn: LocalDate.schema.optional(),
});

export async function relationshipAt(ctx: OperationContext, relationshipId: Id, date: LocalDate) {
  const [facts] = await relationshipFacts(ctx, { relationshipIds: [relationshipId], on: date });
  if (!facts) absent('relationship');
  const { personId, legalEntityId } = facts;
  return { relationshipId, personId, legalEntityId, unitId: Id.schema.safeParse(facts.unitId).data };
}

const recorder = (ctx: OperationContext) => ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId;

export const recognise = defineCommand('learning.recognise', async (ctx, input: z.input<typeof proposal>) => {
  const { relationshipId, certificationCode: code, proposedOn, ...evidence } = proposal.parse(input);
  const subject = await relationshipAt(ctx, relationshipId, proposedOn ?? LocalDate.parse(ctx.clock.now().slice(0, 10)));
  await authorize(ctx, { capability: ctx.can(learningManage) ? learningManage : learningRecognise, subject, classes: ['development'] });
  if (evidence.reusedDates.some(date => date > evidence.completedOn)) refuse('invalid_reused_dates', 'invalid_input');
  for (const id of evidence.documentIds) {
    const document = await getDocument(ctx, { id });
    if (!document || document.personId !== subject.personId) refuse('recognition_document_wrong_person');
  }
  if (evidence.complementItemId) await findItem(ctx, evidence.complementItemId);
  const [row] = await ctx.tx.insert(t).values({ organizationId: ctx.organization.id, relationshipId, personId: subject.personId, legalEntityId: subject.legalEntityId,
    certificationCode: code, evidence, state: 'pending',
  }).returning();
  await recordAuditEvent(ctx, { action: 'learning.recognition.proposed', subject: { kind: recognitionKind, id: row!.id,
    personId: subject.personId, employmentRelationshipId: relationshipId, legalEntityId: subject.legalEntityId } });
  return row!;
});

const escape = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const decisionInput = z.object({ id: Id.schema, decision: z.enum(['accepted', 'needs_complement', 'rejected']), effectiveOn: LocalDate.schema, reason: z.string().trim().max(2000).optional() });
export const decideRecognition = defineCommand('learning.decideRecognition', async (ctx, input: z.input<typeof decisionInput>) => {
  const { id, decision, effectiveOn, reason } = decisionInput.parse(input);
  if (!ctx.can(learningRecognise)) throw new HuvelaError('no_permission', { details: { permission: learningRecognise } });
  const where = and(eq(t.organizationId, ctx.organization.id), eq(t.id, id));
  const [row] = await ctx.tx.select().from(t).where(where).for('update');
  if (!row) absent('learning_recognition');
  await authorize(ctx, { capability: learningRecognise, subject: row, classes: ['development'] });
  ctx.expectVersion(row.version);
  if (row.state !== 'pending') refuse('recognition_already_decided');
  const { evidence, personId, relationshipId, legalEntityId } = row;
  const subject = { kind: recognitionKind, id, personId, relationshipId };
  let certificateId: Id | null = null;
  if (decision === 'needs_complement' && !evidence.complementItemId) refuse('complement_item_required');
  if (decision === 'accepted') {
    const resolved = await certificationTerms(ctx, row, row.certificationCode, effectiveOn);
    if (evidence.minutes < resolved.minimumMinutes) refuse('recognition_hours_insufficient');
    if (resolved.terms.deliveryConstraint === 'in_person_only') refuse('recognition_delivery_not_verified');
    const holding = await grantHolding(ctx, { personId, relationshipId, legalEntityId }, { ...resolved, code: row.certificationCode, from: effectiveOn,
      completedOn: evidence.completedOn, reused: evidence.reusedDates, statedUntil: evidence.statedUntil, recognitionId: row.id,
    });
    const issuer = await getLegalEntity(ctx, { id: legalEntityId });
    const names = await people(ctx).displayNames(ctx, { personIds: [personId], purpose: 'formal' });
    const name = names.get(personId) ?? absent('person');
    const content = [issuer.legalName, name, row.certificationCode, evidence.completedOn, ...evidence.reusedDates, holding?.anchor ?? '', holding?.until ?? '', evidence.note];
    const document = await storeDocumentFor(ctx, { subject, personId, relationshipId, legalEntityId, type: 'training_certificate', dataClass: 'development',
      title: row.certificationCode, file: { name: 'recognition.html', generated: 'text/html', bytes: new TextEncoder().encode(`<!doctype html><meta charset="utf-8">${content.map(value => `<p>${escape(value)}</p>`).join('')}`) },
    });
    certificateId = document.id;
    if (document.current) await requireSignersFor(ctx, { versionId: document.current.id, signers: [{ role: 'worker', personId, relationshipId }] });
  }
  const [updated] = await ctx.tx.update(t).set({ state: decision, decidedBy: recorder(ctx), certificateId, version: row.version + 1 }).where(where).returning();
  await recordAuditEvent(ctx, { action: 'learning.recognition.decided', subject: { kind: recognitionKind, id, personId, employmentRelationshipId: relationshipId, legalEntityId }, reason });
  return updated!;
});

export const recognitions = defineQuery('learning.recognitions', async (ctx, input: { personId?: Id }) => {
  const rows = await readWithAccess(ctx, { capability: learningRecognise, subjectKind: recognitionKind, tables: t, logAllClasses: true,
    subject: { person: t.personId, relationship: t.relationshipId, legalEntity: t.legalEntityId },
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(t), ...select }).from(t).where(and(where, eq(t.organizationId, ctx.organization.id), input.personId ? eq(t.personId, input.personId) : undefined)).orderBy(desc(t.createdAt)),
  });
  return rows.flatMap(({ accessHidden, allowedBy, ...row }) => accessHidden.length ? [] : [row]);
});
