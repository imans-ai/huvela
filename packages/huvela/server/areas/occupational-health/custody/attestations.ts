import { and, eq } from 'drizzle-orm';
import { accidentReportKind, accidentReportSubject } from '../../safety';
import { authorize } from '../../../kernel/access';
import { recordAuditEvent, writeAccessLog } from '../../../kernel/audit';
import { storeDocumentFor, type DocumentFile } from '../../../kernel/documents';
import { HuvelaError } from '../../../kernel/errors';
import { defineCommand, type CommandContext, type OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { defineEventType, publish } from '../../../kernel/outbox';
import { z } from 'zod';
import { ohealthAccidentAttestation as attestations } from './schema';

const TRANSCRIBE = 'huvela.occupational_health.attestation_transcribe';
export const accidentAttestationChanged = defineEventType('occupational-health.accidentAttestation.changed.v1', z.object({}));
const filter = (ctx: OperationContext, reportId: Id) => and(eq(attestations.organizationId, ctx.organization.id), eq(attestations.reportId, reportId));

export async function attestationStatus(ctx: OperationContext, { reportId }: { reportId: Id }) {
  const [row] = await ctx.tx.select({ status: attestations.status }).from(attestations).where(filter(ctx, reportId));
  return row?.status ?? 'missing';
}

async function save(ctx: CommandContext, reportId: Id, reach: Awaited<ReturnType<typeof accidentReportSubject>>, patch: Partial<typeof attestations.$inferInsert>, action: string) {
  const [old] = await ctx.tx.select({ id: attestations.id, version: attestations.version, status: attestations.status }).from(attestations).where(filter(ctx, reportId)).for('update');
  ctx.expectVersion(old?.version ?? 0);
  if (action === 'uploaded' && old && old.status !== 'missing') throw new HuvelaError('domain_rule_violated');
  const version = (old?.version ?? 0) + 1;
  const [row] = old
    ? await ctx.tx.update(attestations).set({ ...patch, version }).where(filter(ctx, reportId)).returning({ id: attestations.id })
    : await ctx.tx.insert(attestations).values({ ...reach, reportId, organizationId: ctx.organization.id, status: 'missing', ...patch, version }).returning({ id: attestations.id });
  await recordAuditEvent(ctx, { action: `occupational-health.accident_attestation.${action}`, subject: { kind: accidentReportKind, id: reportId, legalEntityId: reach.legalEntityId }, changes: [{ table: attestations, id: row!.id, fields: [attestations.status, attestations.version] }] });
  if (action !== 'uploaded') await publish(ctx, accidentAttestationChanged, { subject: { kind: accidentReportKind, id: reportId }, legalEntityId: reach.legalEntityId, data: {} });
  return { version };
}

export const uploadAttestation = defineCommand('occupational-health.uploadAttestation', async (ctx, input: { reportId: Id; file: DocumentFile; onBehalf?: true }) => {
  const reach = await accidentReportSubject(ctx, input);
  await authorize(ctx, input.onBehalf
    ? { capability: TRANSCRIBE, subject: reach, classes: ['health_clinical'] }
    : { capability: 'huvela.self.use', selfOnly: true, subject: reach, classes: ['health_occupational'] });
  const document = await storeDocumentFor(ctx, { ...reach, subject: { kind: accidentReportKind, id: input.reportId }, type: 'sick_note', dataClass: 'health_clinical', file: input.file, writeOnly: true });
  return save(ctx, input.reportId, reach, { documentId: document.id, status: 'missing' }, 'uploaded');
});

type Transcription = { heldByProvider: true } | { heldByProvider?: false; diagnosisCode: string; diagnosisTable: string; physician: string };
export const transcribeAttestation = defineCommand('occupational-health.transcribeAttestation', async (ctx, input: { reportId: Id } & Transcription) => {
  const reach = await accidentReportSubject(ctx, input);
  await authorize(ctx, { capability: TRANSCRIBE, subject: reach, classes: ['health_clinical'] });
  if (input.heldByProvider) return save(ctx, input.reportId, reach, { status: 'held_by_provider', diagnosisCode: null, diagnosisTable: null, physician: null, transcribedBy: null }, 'custody_recorded');
  if (!/^[A-Z][0-9]{2}(?:\.[A-Z0-9]{1,4})?$/.test(input.diagnosisCode) || !input.diagnosisTable.trim() || !input.physician.trim()) throw new HuvelaError('invalid_input');
  const [stored] = await ctx.tx.select({ documentId: attestations.documentId }).from(attestations).where(filter(ctx, input.reportId));
  if (!stored?.documentId) throw new HuvelaError('domain_rule_violated');
  const transcribedBy = ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? ctx.actor.principalId;
  return save(ctx, input.reportId, reach, { status: 'complete', diagnosisCode: input.diagnosisCode, diagnosisTable: input.diagnosisTable.trim(), physician: input.physician.trim(), transcribedBy }, 'transcribed');
});

/** One purpose-limited system read, available only to the filing composition, never to a user. */
export async function accidentAttestationForFiling(ctx: OperationContext, { reportId }: { reportId: Id }) {
  if (ctx.actor.kind !== 'machine' || ctx.actor.actsAsUserId || !ctx.actor.principalId.startsWith('job:')) throw new HuvelaError('no_access');
  const [row] = await ctx.tx.select({ documentId: attestations.documentId, diagnosisCode: attestations.diagnosisCode, diagnosisTable: attestations.diagnosisTable, physician: attestations.physician }).from(attestations).where(and(filter(ctx, reportId), eq(attestations.status, 'complete')));
  if (!row) return null;
  await writeAccessLog(ctx, { allowedBy: { rule: 'occupational_health.accident_filing' }, access: 'read', dataClasses: ['health_clinical'], subjects: { kind: accidentReportKind, ids: [reportId] } });
  return row;
}
