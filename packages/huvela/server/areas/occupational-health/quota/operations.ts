import { and, eq } from 'drizzle-orm';
import { storeDocumentFor } from '../../../kernel/documents';
import { defineCommand } from '../../../kernel/http';
import { defineSubjectKind, type Id, newId } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { type QuotaAssessmentSource, recordQuotaEligibility } from '../../people';
import { quotaAssessment } from './schema';
import { adaptationAudit, anchors } from '../adaptation/operations';
import { mayRead, readingDay, refuse, tenant, writeAccess } from '../exams/store';

const ASSESS = 'huvela.occupational_health.quota_assess';
export const quotaAssessmentKind = defineSubjectKind('occupational_quota_assessment');
type Assessment = typeof quotaAssessment.$inferSelect;

export const concludedQuotaAssessment: QuotaAssessmentSource = async (ctx, input) => {
  const [row] = await ctx.tx.select().from(quotaAssessment).where(and(tenant(ctx, quotaAssessment), eq(quotaAssessment.id, input.assessmentId),
    eq(quotaAssessment.personId, input.personId), eq(quotaAssessment.legalEntityId, input.legalEntityId)));
  if (!row) return null;
  const { status, qualification, assessedOn, validUntil, assessorName } = row;
  return { status, qualification, assessedOn, validUntil, assessorName };
};

export const authorizeQuotaReport: Parameters<typeof import('../../../kernel/documents').registerSubjectAuthorizer>[1] = async (ctx, input) => {
  const [row] = await ctx.tx.select().from(quotaAssessment).where(and(tenant(ctx, quotaAssessment), eq(quotaAssessment.id, input.subjectId), eq(quotaAssessment.reportId, input.documentId)));
  if (!row) return 'denied';
  return await mayRead(ctx, row, ASSESS, true) || await mayRead(ctx, row, 'huvela.self.use', true) ? 'allowed' : 'denied';
};

export const recordQuotaAssessment = defineCommand('occupational-health.recordQuotaAssessment', async (ctx, input: {
  relationshipId: Id; status: Assessment['status']; qualification?: Assessment['qualification']; assessedOn: LocalDate; validUntil?: LocalDate | null;
  assessor: { name: string; council: string; registration: string }; file: Parameters<typeof storeDocumentFor>[1]['file'];
}) => {
  const subject = await anchors(ctx, input.relationshipId, input.assessedOn);
  await writeAccess(ctx, ASSESS, subject, true);
  if (input.assessedOn > readingDay(ctx) || (input.validUntil && input.validUntil < input.assessedOn) || (input.status === 'eligible' && !input.qualification)) refuse('quota_assessment_conclusion', 'invalid_input');
  const { name, council, registration } = input.assessor;
  const [assessorName, assessorCouncil, assessorRegistration] = [name, council, registration].map(value => value.trim());
  if (!assessorName || !assessorCouncil || !assessorRegistration) refuse('quota_assessor_required', 'invalid_input');
  const id = newId();
  // Lei 8.213 art. 93.
  const report = await storeDocumentFor(ctx, { ...subject, subject: { kind: quotaAssessmentKind, id }, type: 'other', dataClass: 'health_clinical', retentionRule: 'occupational_health.exams', file: input.file });
  const [row] = await ctx.tx.insert(quotaAssessment).values({
    ...subject, id, organizationId: ctx.organization.id, status: input.status, qualification: input.qualification ?? null, assessedOn: input.assessedOn,
    validUntil: input.validUntil ?? null, assessorName, assessorCouncil, assessorRegistration, reportId: report.id,
  }).returning();
  await recordQuotaEligibility(ctx, { personId: subject.personId, legalEntityId: subject.legalEntityId, status: input.status, basis: { kind: 'quota_assessment', assessmentId: id } });
  await adaptationAudit(ctx, quotaAssessmentKind, 'quota_assessment.recorded', row!);
  return { id };
});
