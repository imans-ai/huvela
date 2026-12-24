/**
 * The personal data the `governance` area holds, as Processing Registry declarations. Read by the
 * composition root.
 *
 * - Data-subject requests name the Person, what they asked and the answer. The basis is the legal
 *   obligation to answer (LGPD arts. 18 and 19). They are kept to prove the answer for as long as a
 *   labour claim may question it (`labour.records`, awaiting validation like the minimum it uses).
 * - Consent records name the Person, the purpose, the Acceptance or evidence Document that proves
 *   it, the text version and, for a minor, the guardian who gave it (ADR 0072). The controller
 *   bears the burden of proving consent (LGPD art. 8, § 2º), so the basis is that obligation and the
 *   proof is kept for the same defence period.
 * - Incident records name the users who recorded, assessed and closed them, never an affected
 *   Person (they are counted), so there is nothing to export or erase per Person. They are kept at
 *   least five years from the record (`privacy.incident_record`, Resolução CD/ANPD 15/2024, art. 10).
 * - The Ethics channel holds referrals other areas made, whose text may identify the reporter, and
 *   the reporter of a referral only when they consented, apart. The basis is the duty to receive
 *   and follow up reports (Lei 14.457/2022, art. 23). Nothing is exported for a
 *   Person: an access request must not tell the privacy officer who reported, so the channel's
 *   handlers answer that part themselves. No pack sets a period (`governance.ethics_referrals` is
 *   retained until a documented policy exists), and there is no erase handler, so nothing of it is
 *   proposed for disposal.
 */
import { and, asc, eq } from 'drizzle-orm';
import type { ErasureScope, ProcessingDeclaration } from '../../db/schema/columns';
import type { OperationContext } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { consent, dataSubjectRequest, governanceEthicsChannel, governanceEthicsReferral, governanceEthicsReporter, incidentRecord } from './schema';

/** A Person's requests, for their own access request. */
async function requestsOf(ctx: OperationContext, personId: Id): Promise<unknown> {
  return ctx.tx.select({
    protocol: dataSubjectRequest.protocol,
    legalEntityIds: dataSubjectRequest.legalEntityIds,
    right: dataSubjectRequest.right,
    channel: dataSubjectRequest.channel,
    receivedOn: dataSubjectRequest.receivedOn,
    details: dataSubjectRequest.details,
    state: dataSubjectRequest.state,
    dueOn: dataSubjectRequest.dueOn,
    exportedAt: dataSubjectRequest.exportedAt,
    outcome: dataSubjectRequest.outcome,
    answer: dataSubjectRequest.answer,
    closedAt: dataSubjectRequest.closedAt,
  }).from(dataSubjectRequest)
    .where(and(eq(dataSubjectRequest.organizationId, ctx.organization.id), eq(dataSubjectRequest.personId, personId)))
    .orderBy(asc(dataSubjectRequest.receivedOn), asc(dataSubjectRequest.protocol));
}

/** A Person's consents, given, withdrawn and expired, with their proof and text version. */
async function consentsOf(ctx: OperationContext, personId: Id): Promise<unknown> {
  return ctx.tx.select({
    legalEntityId: consent.legalEntityId,
    purpose: consent.purpose,
    means: consent.means,
    acceptanceId: consent.acceptanceId,
    evidenceDocumentId: consent.evidenceDocumentId,
    textVersionId: consent.textVersionId,
    givenBy: consent.givenBy,
    guardianName: consent.guardianName,
    guardianRelation: consent.guardianRelation,
    givenAt: consent.givenAt,
    expiresOn: consent.expiresOn,
    expiredAt: consent.expiredAt,
    withdrawnAt: consent.withdrawnAt,
    withdrawalReason: consent.withdrawalReason,
  }).from(consent)
    .where(and(eq(consent.organizationId, ctx.organization.id), eq(consent.personId, personId)))
    .orderBy(asc(consent.givenAt));
}

/** Disposes of a Person's requests received by one Legal Entity (the disposal path calls it). */
async function eraseRequests(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  await ctx.tx.delete(dataSubjectRequest).where(and(
    eq(dataSubjectRequest.organizationId, ctx.organization.id),
    eq(dataSubjectRequest.personId, personId),
    eq(dataSubjectRequest.legalEntityId, scope.legalEntityId),
  ));
}

/** Disposes of a Person's consents at one Legal Entity (the disposal path calls it). */
async function eraseConsents(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  await ctx.tx.delete(consent).where(and(
    eq(consent.organizationId, ctx.organization.id),
    eq(consent.personId, personId),
    eq(consent.legalEntityId, scope.legalEntityId),
  ));
}

export const privacy = [
  {
    activity: 'governance.data_subject_requests',
    purposeKey: 'huvela.governance.privacy.data_subject_requests',
    dataClasses: ['directory', 'personal_identity'],
    tables: [dataSubjectRequest],
    legalBasis: 'legal_obligation',
    retention: 'labour.records',
    export: requestsOf,
    erase: eraseRequests,
  },
  {
    activity: 'governance.consents',
    purposeKey: 'huvela.governance.privacy.consents',
    dataClasses: ['directory', 'personal_identity'],
    tables: [consent],
    legalBasis: 'legal_obligation',
    retention: 'labour.records',
    export: consentsOf,
    erase: eraseConsents,
  },
  {
    activity: 'governance.incident_records',
    purposeKey: 'huvela.governance.privacy.incident_records',
    dataClasses: ['directory'],
    tables: [incidentRecord],
    legalBasis: 'legal_obligation',
    retention: 'privacy.incident_record',
  },
  {
    activity: 'governance.ethics_referrals',
    purposeKey: 'huvela.governance.privacy.ethics_referrals',
    dataClasses: ['directory', 'whistleblowing_identity'],
    tables: [governanceEthicsChannel, governanceEthicsReferral, governanceEthicsReporter],
    legalBasis: 'legal_obligation',
    retention: 'governance.ethics_referrals',
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
