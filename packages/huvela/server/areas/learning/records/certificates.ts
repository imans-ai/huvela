import { randomBytes } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { authorize } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { generateDocumentFor, recordOnBehalfFor, recordSignature, requireSignersFor, signerFacts, storeDocumentFor } from '../../../kernel/documents';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import { absent, learningRecord, refuse, trainingRecordKind } from '../catalogue/access';
import { findVersion } from '../catalogue/items';
import { findRecord, records } from './records';
import { learningCertificate } from './schema';

const t = learningCertificate;
const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const headings: Readonly<Record<string, string>> = { en: 'Training certificate', es: 'Certificado de formación', pt: 'Certificado de treinamento' };
const fields = ['learner', 'item', 'programme', 'completed_on', 'duration', 'place', 'instructors', 'technical_responsible', 'issuer', 'verification_code'] as const;
export const certificateFields = fields.map(field => ({ key: `learning.${field}`, labelKey: `huvela.learning.certificate.${field}`, dataClass: 'development' as const }));

async function byRecord(ctx: OperationContext, recordId: Id) {
  const [row] = await ctx.tx.select().from(t).where(and(eq(t.organizationId, ctx.organization.id), eq(t.recordId, recordId)));
  return row;
}

export const issueCertificate = defineCommand('learning.issueCertificate', async (ctx, input: { recordId: Id; requiredSigners?: ('worker' | 'technical_responsible')[] }) => {
  const record = await findRecord(ctx, input.recordId);
  await authorize(ctx, { capability: learningRecord, subject: record, classes: ['development'] });
  if (record.sessionId === null || record.snapshot.outcome === 'failed') refuse('record_has_no_certificate');
  if (await byRecord(ctx, record.id)) refuse('certificate_already_issued');
  const definition = record.itemVersionId ? (await findVersion(ctx, record.itemVersionId)).definition : null;
  const roles = [...new Set(input.requiredSigners ?? ['worker'])];
  if (!roles.length || roles.some(role => role !== 'worker' && role !== 'technical_responsible')) refuse('invalid_required_signers', 'invalid_input');
  const responsible = record.snapshot.technicalResponsible;
  const signers = roles.map((role) => {
    if (role === 'worker') return { role, personId: record.personId, relationshipId: record.relationshipId };
    if (!responsible) refuse('technical_responsible_required');
    return responsible.personId ? { role, personId: responsible.personId } : { role, external: { name: responsible.name } };
  });
  const verificationCode = randomBytes(18).toString('base64url');
  const language = definition?.language ?? 'pt-BR';
  const heading = headings[language.toLowerCase().split('-')[0] ?? ''] ?? headings.en!;
  const issuer = await getLegalEntity(ctx, { id: record.legalEntityId });
  const { snapshot } = record;
  const values: Record<string, string> = {
    'learning.learner': snapshot.personName, 'learning.item': snapshot.title, 'learning.programme': snapshot.programme,
    'learning.completed_on': record.completedOn, 'learning.duration': `${(snapshot.inPersonMinutes + snapshot.distanceMinutes) / 60} h`,
    'learning.place': [...new Set(snapshot.intervals.map(entry => entry.place))].join(', '),
    'learning.instructors': snapshot.instructors.map(instructor => `${instructor.name} — ${instructor.qualification}`).join('; '),
    'learning.technical_responsible': responsible ? [responsible.name, responsible.qualification, responsible.registration].filter(Boolean).join(' — ') : '',
    'learning.issuer': issuer.legalName, 'learning.verification_code': verificationCode,
  };
  const anchors = { personId: record.personId, relationshipId: record.relationshipId, legalEntityId: record.legalEntityId, subject: { kind: trainingRecordKind, id: record.id } };
  const document = definition?.certificateTemplateId
    ? await generateDocumentFor(ctx, { ...anchors, templateId: definition.certificateTemplateId, language }, { values: (template) => {
        if (template.type !== 'training_certificate' || template.dataClass !== 'development') refuse('invalid_certificate_template');
        return Object.fromEntries(template.fields.flatMap(field => Object.hasOwn(values, field) ? [[field, values[field]!]] : []));
      } })
    : await storeDocumentFor(ctx, { ...anchors, type: 'training_certificate', dataClass: 'development', title: heading, file: {
        name: 'certificate.html', generated: 'text/html', bytes: new TextEncoder().encode(`<!doctype html><html lang="${escape(language)}"><meta charset="utf-8"><title>${heading}</title><h1>${heading}</h1>${Object.values(values).map(value => `<p>${escape(value)}</p>`).join('')}</html>`),
      } });
  const versionId = document.current?.id ?? absent('document_version');
  const signature = await requireSignersFor(ctx, { versionId, signers });
  const [row] = await ctx.tx.insert(t).values({ organizationId: ctx.organization.id, recordId: record.id, documentId: document.id, verificationCode, versionId }).onConflictDoNothing().returning();
  if (!row) refuse('certificate_already_issued');
  await recordAuditEvent(ctx, { action: 'learning.certificate.issued', subject: { ...anchors.subject,
    personId: record.personId, employmentRelationshipId: record.relationshipId, legalEntityId: record.legalEntityId },
  changes: [{ table: t, id: row.id, fields: [t.recordId, t.documentId, t.versionId] }] });
  return { ...row, signature };
});

type Paper = Omit<Parameters<typeof recordSignature>[1], 'means' | 'signerId'>;

export const recordCertificateOnPaper = defineCommand('learning.recordCertificateOnPaper', async (ctx, { recordId, signerId, ...input }: Paper & { recordId: Id; signerId: Id }) => {
  const record = await findRecord(ctx, recordId);
  await authorize(ctx, { capability: learningRecord, subject: record, classes: ['development'] });
  const certificate = await byRecord(ctx, recordId) ?? absent('training_certificate');
  const [prior] = await signerFacts(ctx, { versionIds: [certificate.versionId] });
  const signer = prior?.signers.find(entry => entry.id === signerId) ?? absent('document_signer');
  if (signer.requestId) await recordOnBehalfFor(ctx, { ...input, acceptanceIds: [signer.requestId] });
  else await recordSignature(ctx, { ...input, means: 'on_behalf', signerId });
  await recordAuditEvent(ctx, { action: 'learning.certificate.paper_recorded', subject: { kind: trainingRecordKind, id: recordId,
    personId: record.personId, employmentRelationshipId: record.relationshipId, legalEntityId: record.legalEntityId } });
  const [signature] = await signerFacts(ctx, { versionIds: [certificate.versionId] });
  return signature!;
});

export const certificate = defineQuery('learning.certificate', async (ctx, input: { recordId: Id; mine?: boolean }) => {
  const [visible] = await records(ctx, input);
  if (!visible?.snapshot || !('title' in visible.snapshot)) absent('training_certificate');
  const row = await byRecord(ctx, input.recordId);
  if (!row) return null;
  const [state] = await signerFacts(ctx, { versionIds: [row.versionId] });
  return { ...row, complete: state?.complete ?? false, signers: state?.signers.map(({ id, role, means, state, answeredAt, onBehalf, requestId }) => ({
    id, role, means, state, answeredAt, recordedBy: onBehalf?.recordedBy ?? null, requestId: role === 'worker' ? requestId : null,
  })) ?? [] };
});

export async function pendingCertificateSignatures(ctx: OperationContext) {
  const issued = await ctx.tx.select({ recordId: t.recordId, versionId: t.versionId }).from(t)
    .where(eq(t.organizationId, ctx.organization.id));
  if (!issued.length) return [];
  const visible = (await records(ctx, { issuedCertificateOnly: true }))
    .filter(row => row.snapshot && 'title' in row.snapshot && !row.snapshot.discreet);
  const allowed = new Set(visible.map(row => row.id));
  const versionByRecord = new Map(issued.filter(row => allowed.has(row.recordId)).map(row => [row.recordId, row.versionId]));
  if (!versionByRecord.size) return [];
  const facts = await signerFacts(ctx, { versionIds: [...versionByRecord.values()] });
  const pending = new Map(facts.filter(row => !row.complete).map(row => [row.versionId, row.signers.filter(signer => signer.state === 'pending').length]));
  return visible.flatMap((row) => {
    const total = pending.get(versionByRecord.get(row.id)!);
    if (!total || !row.snapshot || !('title' in row.snapshot)) return [];
    return [{ id: row.id, title: row.snapshot.title, person: row.snapshot.personName, completedOn: row.completedOn, total }];
  });
}
