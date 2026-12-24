import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { type DocumentFile, getDocument, storeDocumentFor } from '../../../kernel/documents';
import { defineCommand, defineQuery, type CommandContext, type OperationContext } from '../../../kernel/http';
import { HuvelaError } from '../../../kernel/errors';
import { Id } from '../../../kernel/ids';
import { defineEventType, publish } from '../../../kernel/outbox';
import { LocalDate } from '../../../kernel/time';
import { ensureExam, perform, snapshot } from '../exams/commands';
import { needsFor } from '../exams/needs';
import type { ExamPurpose } from '../exams/ports';
import type { Physician, Procedure } from '../exams/schema';
import { audit, change, editing, examKind, type Exam, findExam, HEALTH, history, MANAGE, mayRead, readingDay, refuse, requirePermission, SELF, serving, subjectOf, tenant, VIEW, writeAccess } from '../exams/store';
import { deriveFitness, type FitnessScope, type FitnessView, type Restriction } from './domain/fitness';
import { determination } from './schema';

export const examConcluded = defineEventType('occupational-health.exam.concluded.v1', z.object({ examId: Id.schema }));

type DeterminationInput = {
  examId: Id;
  official: string;
  determinedOn: LocalDate;
  scope: { functionCode: string; activities?: readonly string[]; validUntil?: LocalDate };
  physician: Physician;
  restrictions?: readonly Restriction[];
  certificate: { file: DocumentFile; clinical: boolean; writeOnly?: boolean } | { documentId: Id; versionId: Id };
};

export async function referencedCertificate(ctx: OperationContext, subject: Pick<Exam, 'personId' | 'relationshipId' | 'legalEntityId'>, input: { documentId: Id; versionId: Id }) {
  const doc = await getDocument(ctx, { id: input.documentId });
  const clinical = doc.dataClass === 'health_clinical';
  if (doc.type !== 'medical_certificate' || doc.personId !== subject.personId || doc.relationshipId !== subject.relationshipId || doc.legalEntityId !== subject.legalEntityId
    || (!clinical && doc.dataClass !== HEALTH) || doc.clinicalReview === 'pending' || doc.current?.id !== input.versionId) refuse('import_certificate_reference', 'invalid_input');
  await writeAccess(ctx, MANAGE, subject, clinical);
  return { clinical, certificateId: doc.id, certificateVersionId: input.versionId };
}

async function certificateFor(ctx: CommandContext, row: Exam, certificate: DeterminationInput['certificate']) {
  if ('documentId' in certificate) return referencedCertificate(ctx, row, certificate);
  const clinical = certificate.clinical !== false;
  if (clinical && !certificate.writeOnly) await writeAccess(ctx, MANAGE, row, true);
  const { file } = certificate;
  // Never preserve the original file name in a health read or in the audit log.
  const extension = ['pdf', 'png', 'jpg', 'jpeg', 'html'].find(suffix => file.name.toLowerCase().endsWith(`.${suffix}`));
  const doc = await storeDocumentFor(ctx, {
    type: 'medical_certificate', personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId,
    subject: { kind: examKind, id: row.id }, dataClass: clinical ? 'health_clinical' : HEALTH,
    file: { ...file, name: `fitness-certificate.${extension ?? 'pdf'}` }, writeOnly: certificate.writeOnly, retentionRule: 'occupational_health.exams',
  });
  return { clinical, certificateId: doc.id };
}

export async function effectiveDeterminations(ctx: OperationContext, examIds: readonly Id[]) {
  if (!examIds.length) return [];
  const rows = await ctx.tx.select().from(determination).where(and(tenant(ctx, determination), inArray(determination.examId, [...examIds])))
    .orderBy(desc(determination.determinedOn), desc(determination.id));
  const superseded = new Set(rows.map(row => row.correctsId));
  return rows.filter(row => !superseded.has(row.id));
}

async function conclude(ctx: CommandContext, row: Exam, input: DeterminationInput, correctsId: Id | null) {
  if (row.state !== (correctsId ? 'concluded' : 'performed') || !row.performedOn) refuse('determination_not_available');
  const determinedOn = LocalDate.parse(input.determinedOn);
  const validUntil = input.scope.validUntil ? LocalDate.parse(input.scope.validUntil) : null;
  const activities = [...new Set(input.scope.activities ?? [])];
  if (determinedOn < row.performedOn || determinedOn > readingDay(ctx) || !input.scope.functionCode.trim() || (activities.length > 0 && (!validUntil || validUntil < determinedOn))) refuse('invalid_fitness_scope', 'invalid_input');
  const { rules } = await serving(ctx, row.legalEntityId, determinedOn);
  const conclusion = Object.hasOwn(rules.conclusions, input.official) ? rules.conclusions[input.official] : undefined;
  if (!conclusion) refuse('invalid_official_conclusion', 'invalid_input');
  const restrictions = (input.restrictions ?? []).map(({ type, from, until, activity }) => {
    const first = LocalDate.parse(from);
    const last = until ? LocalDate.parse(until) : null;
    if (!['no_night_work', 'no_lifting', 'no_activity'].includes(type) || (last && last <= first) || (activity && !activities.includes(activity))) refuse('invalid_restriction', 'invalid_input');
    return { type, from: first, until: last, ...(activity ? { activity } : {}) };
  });
  const physician = snapshot(input.physician);
  const certificate = await certificateFor(ctx, row, input.certificate);
  const [saved] = await ctx.tx.insert(determination).values({ organizationId: ctx.organization.id, examId: row.id, official: input.official, conclusion,
    functionCode: input.scope.functionCode, activities, determinedOn, validUntil, physician, restrictions, ...certificate, correctsId }).returning();
  const updated = await change(ctx, row, { state: 'concluded' }, correctsId ? 'determination.corrected' : 'determination.recorded', [
    { table: determination, id: saved!.id, fields: [determination.examId] },
  ]);
  await publish(ctx, examConcluded, { subject: { kind: examKind, id: row.id }, legalEntityId: row.legalEntityId, data: { examId: row.id } });
  return { id: saved!.id, examId: row.id, version: updated.version };
}

/** Minimal administrative ASO projection for the filing worker. Never reads a clinical document. */
export async function healthMonitoringFilingFacts(ctx: OperationContext, input: { examId: Id }) {
  if (ctx.actor.kind !== 'machine' || ctx.actor.actsAsUserId || !ctx.actor.principalId.startsWith('job:')) throw new HuvelaError('no_access');
  const exam = await findExam(ctx, input.examId);
  if (!exam || exam.state !== 'concluded') return null;
  const [current] = await effectiveDeterminations(ctx, [exam.id]);
  if (!current) return null;
  const { rules } = await serving(ctx, exam.legalEntityId, current.determinedOn);
  const subject = await subjectOf(ctx, exam.relationshipId, current.determinedOn);
  const purposeCode = rules.purposeCodes[exam.purpose];
  return { legalEntityId: exam.legalEntityId, relationshipId: exam.relationshipId, personId: exam.personId,
    relationshipKind: subject?.kind ?? null, determinedOn: current.determinedOn, purposeCode: purposeCode === undefined ? null : String(purposeCode),
    official: current.official, physician: current.physician, procedures: exam.procedures };
}

export const recordDetermination = defineCommand('occupational-health.recordDetermination', async (ctx, input: DeterminationInput) => conclude(ctx, await editing(ctx, input.examId), input, null));

export const correctDetermination = defineCommand('occupational-health.correctDetermination', async (ctx, input: DeterminationInput & { correctsId: Id }) => {
  const row = await editing(ctx, input.examId);
  const [current] = await effectiveDeterminations(ctx, [row.id]);
  if (!current || current.id !== input.correctsId) refuse('determination_not_current');
  return conclude(ctx, row, input, current.id);
});

type Result = Omit<DeterminationInput, 'examId'> & { relationshipId: Id; purpose: ExamPurpose; performedOn: LocalDate; procedures: readonly Procedure[]; providerReference: string };
export const importResults = defineCommand('occupational-health.importResults', async (ctx, input: { results: readonly Result[] }) => {
  requirePermission(ctx, MANAGE);
  if (!input.results.length || input.results.length > 100) refuse('invalid_result_batch', 'invalid_input');
  const out: { examId: Id; duplicate: boolean }[] = [];
  for (const result of input.results) {
    const { relationshipId, purpose, providerReference } = result;
    const date = LocalDate.parse(result.performedOn);
    if (!/^[a-zA-Z0-9_.:-]{1,100}$/.test(providerReference)) refuse('invalid_provider_reference', 'invalid_input');
    const subject = await subjectOf(ctx, relationshipId, date);
    if (!subject) refuse('employment_relationship', 'not_found');
    await writeAccess(ctx, MANAGE, subject);
    const anchor = `provider:${date}:${providerReference}`;
    const existing = (await history(ctx, relationshipId)).find(row => row.purpose === purpose && row.performedOn === date && row.providerReference === providerReference);
    const row = existing ?? await ensureExam(ctx, subject, { purpose, anchor, dueOn: purpose === 'admission' ? subject.start : date, providerReference });
    if (row.state === 'concluded') {
      if (row.performedOn !== date || row.providerReference !== providerReference) refuse('import_conflicts_with_exam');
      await audit(ctx, 'exam.import_repeated', row.id, row);
      out.push({ examId: row.id, duplicate: true });
      continue;
    }
    const performed = await perform(ctx, row, result);
    await conclude(ctx, performed, { ...result, examId: row.id }, null);
    if (row.providerReference !== providerReference) await change(ctx, { ...performed, version: performed.version + 1 }, { providerReference }, 'exam.import_linked');
    out.push({ examId: row.id, duplicate: false });
  }
  return out;
});

export const fitness = defineQuery('occupational-health.fitness', async (ctx, input: { relationshipId: Id; date: LocalDate; scope?: FitnessScope }): Promise<FitnessView> => {
  const date = LocalDate.parse(input.date);
  const subject = await subjectOf(ctx, input.relationshipId, date);
  if (!subject || !(await mayRead(ctx, subject, VIEW) || await mayRead(ctx, subject, SELF))) return { value: 'unknown' };
  const rows = await history(ctx, subject.relationshipId);
  const evidence = await effectiveDeterminations(ctx, rows.filter(row => row.purpose !== 'termination').map(row => row.id));
  const needs = await needsFor(ctx, subject, date, rows);
  const pending = !input.scope?.activity && !input.scope?.functionCode && needs.some(row => ['required', 'pending', 'overdue'].includes(row.state) && ['admission', 'periodic', 'return', 'risk_change'].includes(row.purpose));
  return deriveFitness({ evidence, date, scope: input.scope, pending, overdue: needs.some(row => row.purpose === 'periodic' && row.state === 'overdue') });
});

export async function authorizeExamDocument(ctx: OperationContext, input: { subjectId: Id; documentId: Id }): Promise<'allowed' | 'denied'> {
  const row = await findExam(ctx, input.subjectId);
  if (!row) return 'denied';
  const [certificate] = await ctx.tx.select({ clinical: determination.clinical }).from(determination).where(and(tenant(ctx, determination), eq(determination.examId, row.id), eq(determination.certificateId, input.documentId)));
  if (!certificate && row.referralId !== input.documentId) return 'denied';
  const clinical = certificate?.clinical ?? false;
  if (await mayRead(ctx, row, SELF, clinical) || await mayRead(ctx, row, VIEW, clinical)) return 'allowed';
  return 'denied';
}
