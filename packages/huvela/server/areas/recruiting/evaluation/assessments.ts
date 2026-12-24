import { and, desc, eq, getTableColumns } from 'drizzle-orm';
import { readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { portFor } from '../../../kernel/country';
import { getDocument } from '../../../kernel/documents';
import { defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import { subjectKinds } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { managedCandidacy, reachedCandidacy } from '../candidacies/access';
import { candidacyKind } from '../candidacies/kinds';
import { recruitingCandidacy } from '../candidacies/schema';
import { actorId, groupErrors } from '../configuration/errors';
import { RECRUITING_CONFIGURE, RECRUITING_VIEW, recruitingToday } from '../configuration/kinds';
import { selectionRulesPort } from '../openings/ports';
import { ASSESSMENT_STATUSES, type AssessmentResult, assessmentProvider } from './ports';
import { type AssessmentClassification, recruitingAssessment, recruitingAssessmentProvider } from './schema';

const { refuse, noPermission, notFound } = groupErrors('evaluation');
const textRequired = (value: string | undefined) => !!value?.trim() && value.trim().length <= 200;

export const configureAssessmentProvider = defineCommand('recruiting.configureAssessmentProvider', async (ctx, input: { legalEntityId: Id; provider: string; enabled: boolean; classification?: AssessmentClassification }) => {
  if (!ctx.can(RECRUITING_CONFIGURE)) throw noPermission(RECRUITING_CONFIGURE);
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  if (input.provider !== 'manual' && !assessmentProvider(input.provider)) throw refuse('invalid_input', 'assessment_provider_unknown');
  const today = recruitingToday(ctx);
  const classification = input.classification;
  if (input.enabled && (classification || portFor(entity, selectionRulesPort, today).requiresInstrumentClassification)) {
    if (!classification || !['psychological_test', 'not_psychological_test'].includes(classification.kind) || !textRequired(classification.reference)) {
      throw refuse('domain_rule_violated', 'assessment_classification_required');
    }
    const professional = classification.professional;
    if (classification.kind === 'psychological_test' && (!professional || !textRequired(professional.name) || !textRequired(professional.region) || !textRequired(professional.number) || !LocalDate.is(professional.verifiedOn) || professional.verifiedOn > today)) {
      throw refuse('domain_rule_violated', 'assessment_professional_required');
    }
  }
  const values = { enabled: input.enabled, classification: input.enabled ? classification ?? null : null, recordedAt: ctx.clock.now(), recordedBy: actorId(ctx) };
  const [row] = await ctx.tx.insert(recruitingAssessmentProvider).values({ ...values, organizationId: ctx.organization.id, legalEntityId: entity.id, provider: input.provider })
    .onConflictDoUpdate({ target: [recruitingAssessmentProvider.organizationId, recruitingAssessmentProvider.legalEntityId, recruitingAssessmentProvider.provider], set: values }).returning({ id: recruitingAssessmentProvider.id });
  await recordAuditEvent(ctx, { action: 'recruiting.assessment_provider.configured', subject: { kind: subjectKinds.parse('legal_entity'), id: entity.id, legalEntityId: entity.id },
    changes: [{ table: recruitingAssessmentProvider, id: row!.id, fields: [recruitingAssessmentProvider.provider, recruitingAssessmentProvider.enabled, recruitingAssessmentProvider.classification] }],
  });
  return { enabled: input.enabled };
});

export const recordAssessment = defineCommand('recruiting.recordAssessment', async (ctx, input: { id: Id } & ({ provider: 'manual'; result: AssessmentResult } | { provider: string; reference: string })) => {
  const candidate = await managedCandidacy(ctx, input.id);
  const [config] = await ctx.tx.select({ enabled: recruitingAssessmentProvider.enabled }).from(recruitingAssessmentProvider).where(and(
    eq(recruitingAssessmentProvider.organizationId, ctx.organization.id), eq(recruitingAssessmentProvider.legalEntityId, candidate.legalEntityId), eq(recruitingAssessmentProvider.provider, input.provider),
  ));
  if (!config?.enabled) throw refuse('domain_rule_violated', 'assessment_provider_disabled');
  const provider = assessmentProvider(input.provider);
  const result = 'result' in input && input.provider === 'manual' ? input.result : provider && 'reference' in input ? await provider.result(ctx, { candidacyId: candidate.id, reference: input.reference }) : null;
  if (!result || !ASSESSMENT_STATUSES.includes(result.status) || (result.status === 'completed' && !result.documentId)) throw refuse('invalid_input', 'assessment_result_invalid');
  const documentId = result.documentId ?? null;
  if (documentId) {
    const doc = await getDocument(ctx, { id: documentId });
    if (doc.dataClass !== 'recruitment' || doc.personId !== candidate.personId || doc.legalEntityId !== candidate.legalEntityId || doc.subject?.kind !== candidacyKind || doc.subject.id !== candidate.id) {
      throw refuse('invalid_input', 'assessment_document_invalid');
    }
  }
  const [row] = await ctx.tx.insert(recruitingAssessment).values({ organizationId: ctx.organization.id, candidacyId: candidate.id, provider: input.provider, status: result.status, documentId, at: ctx.clock.now() }).returning({ id: recruitingAssessment.id });
  await recordAuditEvent(ctx, { action: 'recruiting.assessment.recorded', subject: { kind: candidacyKind, id: candidate.id, personId: candidate.personId, legalEntityId: candidate.legalEntityId },
    changes: [{ table: recruitingAssessment, id: row!.id, fields: [recruitingAssessment.provider, recruitingAssessment.status, recruitingAssessment.documentId] }],
  });
  return { id: row!.id, status: result.status, documentId };
});

export const assessmentsOf = defineQuery('recruiting.assessmentsOf', async (ctx, input: { id: Id }) => {
  const reached = await reachedCandidacy(ctx, input.id);
  if (!reached.granted || reached.role !== 'recruiter') throw notFound('candidacy');
  const rows = await readWithAccess(ctx, {
    capability: RECRUITING_VIEW, subjectKind: candidacyKind, tables: recruitingAssessment,
    subject: { person: recruitingCandidacy.personId, legalEntity: recruitingCandidacy.legalEntityId, unit: recruitingCandidacy.unitId },
    query: async ({ where, select }) => ctx.tx.select({ ...getTableColumns(recruitingAssessment), ...select }).from(recruitingAssessment)
      .innerJoin(recruitingCandidacy, and(eq(recruitingCandidacy.organizationId, recruitingAssessment.organizationId), eq(recruitingCandidacy.id, recruitingAssessment.candidacyId)))
      .where(and(where, eq(recruitingAssessment.organizationId, ctx.organization.id), eq(recruitingAssessment.candidacyId, input.id))).orderBy(desc(recruitingAssessment.at)),
  });
  return rows.flatMap(({ id, status, documentId, at, provider }) => status ? [{ id, status, documentId: documentId ?? null, at, provider }] : []);
});
