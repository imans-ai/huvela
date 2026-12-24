/**
 * Medical certificates and the clinical record (ADR 0032).
 *
 * - `submitMyCertificate` (the person, from a phone): tells of a sickness or an accident and sends
 *   the certificate, now or later. With no absence yet, a `reported` Absence of the pack's sickness
 *   (or accident) type is written for HR to confirm, with no Approval Case; the reach into the past
 *   is the notice window (30 days by default) and never a locked period.
 * - `submitCertificate` (HR, or a manager handing in paper): the same intake about someone else.
 * - `reviewCertificate` (the reviewer): accepts the administrative facts, asks for information or
 *   refuses; accepting confirms a `reported` absence. The diagnosis is never part of the review.
 * - `openCertificateFile`: a 120-second link to the file, under `huvela.time_off.certificates_review`
 *   with a Grant carrying `health_clinical`, with a reason, access-logged.
 * - `recordClinicalDetails` and `linkContinuation`: the clinical record (diagnosis with the
 *   patient's authorisation; "continues absence X"), under the same capability. The link changes
 *   the employer-paid days already used, which re-treats the absence; everyone else sees only that
 *   consequence.
 * - `certificateQueue`: the reviewer's queue, with a neutral review item when a sickness started
 *   within the aggregation window of an earlier one that is not linked.
 *
 * Hidden: where the file is stored (a Document of the person), who may read which layer, the
 * absence the notice creates, the pack's sickness type, the reach and lock checks.
 */
import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { authorize, linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { getDocument, readLink, storeAttachedDocument } from '../../../kernel/documents';
import type { ReadLink, UploadedFile } from '../../../kernel/documents';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { people } from '../../../kernel/people-port';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { absenceTypes } from '../types';
import { todayIn } from '../absences/kinds';
import { timeOffAbsence } from '../absences/schema';
import { recordForArea } from '../absences/system-writes';
import { type LeaveContext, REASONS, confirmReported, isSickness, leaveContext, retreatAbsence } from './core';
import { type CertificateDecision, type CertificateReviewState, isReviewable } from './domain/vocabulary';
import { notFound, refuse } from './errors';
import { CERTIFICATES, MANAGE, SELF, certificateKind, clinicalRecordKind } from './kinds';
import { usesClinicalReviewOnly } from './certificate-settings';
import { leaveUpdateType } from './notices';
import { leavesOf } from './pack';
import { syncCertificateRetention } from './retention';
import { type CertificateRow, timeOffCertificate, timeOffClinicalRecord } from './schema';
import { benefitCaseOf, splitOf } from './sickness';

import { readReachSettings } from '../requests';

/**
 * The document-type Catalog code a certificate file is stored under: the documents kernel's
 * `sick_note`, always `health_clinical` (its `medical_certificate` is the occupational exam,
 * `health_occupational`).
 */
export const CERTIFICATE_DOCUMENT_TYPE = 'sick_note';

/**
 * The retention code of certificate files: five years after the absence the certificate justifies
 * ends, proposed by the `br` pack and awaiting validation, with one clock per absence
 * (`./retention.ts`).
 */
export const CERTIFICATE_RETENTION = 'time-off.certificates';

export interface CertificateFacts {
  readonly issuedOn?: LocalDate | null;
  readonly daysRecommended?: number | null;
  readonly periodFrom?: LocalDate | null;
  readonly periodTo?: LocalDate | null;
  readonly issuerName?: string | null;
  readonly issuerRegistration?: string | null;
}

export interface SubmitMyCertificateInput extends CertificateFacts {
  /** The absence it justifies; left out to tell of a new one from `startsOn`. */
  readonly absenceId?: Id | null;
  /** The relationship, when the person has more than one in force. */
  readonly relationshipId?: Id | null;
  /** The first day away (a new absence). */
  readonly startsOn?: LocalDate | null;
  /** The last day away as the certificate says, if it says one. */
  readonly endsOn?: LocalDate | null;
  /** An accident at work rather than a sickness. */
  readonly workAccident?: boolean;
  /** The photo or PDF of the certificate; left out to send it later. */
  readonly file?: UploadedFile | null;
}

export interface SubmitCertificateInput extends CertificateFacts {
  readonly relationshipId: Id;
  readonly absenceId?: Id | null;
  readonly file?: UploadedFile | null;
  /** Who handed it in: HR scanning a paper, or a manager passing it on. */
  readonly submittedBy: 'hr' | 'manager';
}

export interface CertificateResult {
  readonly id: Id;
  readonly absenceId: Id | null;
  readonly reviewState: CertificateReviewState;
  readonly hasFile: boolean;
  readonly version: number;
}

const actorId = (ctx: OperationContext): string | null => (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? null);

const resultOf = (row: CertificateRow): CertificateResult => ({
  id: row.id,
  absenceId: row.absenceId,
  reviewState: row.reviewState,
  hasFile: row.documentId !== null,
  version: row.version,
});

const subjectOf = (row: Pick<CertificateRow, 'id' | 'personId' | 'legalEntityId' | 'relationshipId'>) => ({
  kind: certificateKind,
  id: row.id,
  personId: row.personId,
  legalEntityId: row.legalEntityId,
  employmentRelationshipId: row.relationshipId,
});

function checkFacts(facts: CertificateFacts): void {
  if (facts.daysRecommended !== undefined && facts.daysRecommended !== null && (!Number.isInteger(facts.daysRecommended) || facts.daysRecommended < 0 || facts.daysRecommended > 730)) {
    throw refuse('invalid_input', 'days_recommended', ['daysRecommended']);
  }
  if (facts.periodFrom && facts.periodTo && facts.periodTo < facts.periodFrom) throw refuse('invalid_input', 'period_order', ['periodTo']);
}

const textOf = (value: string | null | undefined, max: number): string | null => {
  const trimmed = value?.trim() ?? '';
  return trimmed ? trimmed.slice(0, max) : null;
};

/** The pack's (or the Organization's) sickness or accident type of a Legal Entity, for a notice. */
async function sicknessTypeCode(ctx: OperationContext, legalEntityId: Id, on: LocalDate, accident: boolean): Promise<string> {
  const view = await absenceTypes(ctx, { legalEntityId, on });
  const wanted = accident ? 'work_accident' : 'sickness';
  const type = view.types.find(item => item.source === 'pack' && item.attributes.category === wanted)
    ?? view.types.find(item => item.attributes.category === wanted);
  if (!type) throw refuse('domain_rule_violated', 'no_sickness_type');
  return type.code;
}

/** The person's live sickness or accident absence that covers a date, if any. */
async function coveringSickness(ctx: OperationContext, relationshipId: Id, on: LocalDate): Promise<Id | null> {
  const [row] = await ctx.tx.select({ id: timeOffAbsence.id }).from(timeOffAbsence).where(and(
    eq(timeOffAbsence.organizationId, ctx.organization.id),
    eq(timeOffAbsence.relationshipId, relationshipId),
    inArray(timeOffAbsence.state, ['reported', 'confirmed']),
    inArray(timeOffAbsence.category, ['sickness', 'work_accident']),
    sql`${timeOffAbsence.startsOn} <= ${on} and coalesce(${timeOffAbsence.endsOn}, ${timeOffAbsence.expectedEnd}, ${on}) >= ${on}`,
  )).limit(1);
  return row?.id ?? null;
}

/**
 * Stores the certificate file as a Document attached to the certificate, whose reads this group
 * decides (the subject authorizer of `registration.ts`): the documents screens never open it
 * under a documents Grant alone.
 */
async function storeFile(ctx: CommandContext, input: { certificateId: Id; file: UploadedFile; self: boolean; personId: Id; relationshipId: Id; legalEntityId: Id }): Promise<Id> {
  const stored = await storeAttachedDocument(ctx, {
    type: CERTIFICATE_DOCUMENT_TYPE,
    subject: { kind: certificateKind, id: input.certificateId },
    anchors: { personId: input.personId, relationshipId: input.relationshipId, legalEntityId: input.legalEntityId },
    file: input.file,
    retentionRule: CERTIFICATE_RETENTION,
    byOwner: input.self,
  });
  return stored.documentId;
}

/** Writes a received certificate (the intake commands' write path, also the demo's); access is the caller's. */
export async function insertCertificate(ctx: CommandContext, input: CertificateFacts & {
  personId: Id;
  relationshipId: Id;
  legalEntityId: Id;
  absenceId: Id | null;
  submittedBy: 'self' | 'manager' | 'hr';
  documentId: Id | null;
  /** The id the certificate takes (its file was stored against it first); a new one when left out. */
  id?: Id;
  /** A certificate already reviewed when it is recorded (an import, the demo). */
  reviewed?: CertificateDecision | null;
}): Promise<CertificateRow> {
  checkFacts(input);
  const [row] = await ctx.tx.insert(timeOffCertificate).values({
    ...(input.id ? { id: input.id } : {}),
    organizationId: ctx.organization.id,
    personId: input.personId,
    relationshipId: input.relationshipId,
    legalEntityId: input.legalEntityId,
    absenceId: input.absenceId,
    submittedBy: input.submittedBy,
    submittedByUserId: actorId(ctx),
    receivedAt: ctx.clock.now(),
    issuedOn: input.issuedOn ? LocalDate.parse(input.issuedOn) : null,
    daysRecommended: input.daysRecommended ?? null,
    periodFrom: input.periodFrom ? LocalDate.parse(input.periodFrom) : null,
    periodTo: input.periodTo ? LocalDate.parse(input.periodTo) : null,
    issuerName: textOf(input.issuerName, 200),
    issuerRegistration: textOf(input.issuerRegistration, 60),
    reviewState: input.reviewed ?? 'received',
    ...(input.reviewed ? { reviewedAt: ctx.clock.now(), reviewedBy: actorId(ctx) } : {}),
    documentId: input.documentId,
  }).returning();
  if (!row) throw new Error('time-off: the certificate row was not written');
  await recordAuditEvent(ctx, {
    action: 'time-off.certificate.received',
    subject: subjectOf(row),
    changes: [{ table: timeOffCertificate, id: row.id, fields: [timeOffCertificate.reviewState, timeOffCertificate.documentId, timeOffCertificate.absenceId] }],
  });
  if (row.absenceId) await syncCertificateRetention(ctx, row.absenceId);
  return row;
}

/** The person tells of a sickness or an accident and sends the certificate, now or later. */
export const submitMyCertificate = defineCommand('time-off.submitMyCertificate', async (ctx, input: SubmitMyCertificateInput): Promise<CertificateResult> => {
  const personId = await linkedPersonOf(ctx);
  if (personId === null) throw refuse('domain_rule_violated', 'not_linked');
  let context: LeaveContext | null = null;
  let relationshipId: Id;
  let legalEntityId: Id;
  if (input.absenceId) {
    context = await leaveContext(ctx, input.absenceId);
    if (context.absence.personId !== personId) throw refuse('no_access', 'not_yours');
    if (!isSickness(context.absence.category)) throw refuse('invalid_input', 'not_a_sickness', ['absenceId']);
    relationshipId = context.absence.relationshipId;
    legalEntityId = context.absence.legalEntityId;
  }
  else {
    if (!input.startsOn) throw refuse('invalid_input', 'start_required', ['startsOn']);
    const startsOn = LocalDate.parse(input.startsOn);
    const relationships = await people(ctx).relationshipsOf(ctx, { personId, on: startsOn });
    const chosen = input.relationshipId ? relationships.find(item => item.relationshipId === input.relationshipId) : relationships.length === 1 ? relationships[0] : undefined;
    if (!chosen) throw refuse('invalid_input', relationships.length === 0 ? 'no_relationship' : 'choose_relationship', ['relationshipId']);
    relationshipId = chosen.relationshipId;
    legalEntityId = chosen.legalEntityId;
  }
  // The person tells of their own health fact: the self rule decides it on `time`, as a notice of a
  // protected type (requests group), even when the person may not read the class back.
  await authorize(ctx, {
    capability: SELF,
    subject: { personId, relationshipId, legalEntityId },
    classes: ['time'],
    selfOnly: true,
  });

  let absenceId = context?.absence.id ?? null;
  if (!absenceId) {
    const startsOn = LocalDate.parse(input.startsOn!);
    const endsOn = input.endsOn ? LocalDate.parse(input.endsOn) : null;
    if (endsOn !== null && endsOn < startsOn) throw refuse('invalid_input', 'end_before_start', ['endsOn']);
    const entity = await getLegalEntity(ctx, { id: legalEntityId });
    const today = todayIn(ctx, entity.timeZone);
    const { workerDays } = await readReachSettings(ctx);
    if (startsOn < LocalDate.addDays(today, -workerDays)) throw refuse('domain_rule_violated', 'too_far_back', ['startsOn'], { days: workerDays });
    absenceId = await coveringSickness(ctx, relationshipId, startsOn);
    if (!absenceId) {
      // A `reported` absence for HR to confirm, with no Approval Case; never into a locked period.
      const written = await recordForArea(ctx, {
        relationshipId,
        typeCode: await sicknessTypeCode(ctx, legalEntityId, startsOn, input.workAccident ?? false),
        startsOn,
        endsOn: endsOn ?? startsOn,
        expectedEnd: endsOn ?? startsOn,
        expectedEndEstimated: endsOn === null,
        origin: 'notice',
        state: 'reported',
      });
      absenceId = written.id;
    }
  }
  const certificateId = newId();
  const documentId = input.file ? await storeFile(ctx, { certificateId, file: input.file, self: true, personId, relationshipId, legalEntityId }) : null;
  const row = await insertCertificate(ctx, { ...input, id: certificateId, personId, relationshipId, legalEntityId, absenceId, submittedBy: 'self', documentId });
  return resultOf(row);
});

/** HR (or a manager passing on paper) hands in a certificate about someone else. */
export const submitCertificate = defineCommand('time-off.submitCertificate', async (ctx, input: SubmitCertificateInput): Promise<CertificateResult> => {
  const facts = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
  if (!facts) throw notFound('time_off_absence');
  await authorize(ctx, {
    capability: MANAGE,
    subject: { personId: facts.personId, relationshipId: facts.relationshipId, legalEntityId: facts.legalEntityId },
    classes: ['time', 'health_occupational'],
  });
  if (input.absenceId) {
    const context = await leaveContext(ctx, input.absenceId);
    if (context.absence.relationshipId !== facts.relationshipId) throw refuse('invalid_input', 'other_relationship', ['absenceId']);
  }
  const certificateId = newId();
  const documentId = input.file
    ? await storeFile(ctx, { certificateId, file: input.file, self: false, personId: facts.personId, relationshipId: facts.relationshipId, legalEntityId: facts.legalEntityId })
    : null;
  const row = await insertCertificate(ctx, {
    ...input,
    id: certificateId,
    personId: facts.personId,
    relationshipId: facts.relationshipId,
    legalEntityId: facts.legalEntityId,
    absenceId: input.absenceId ?? null,
    submittedBy: input.submittedBy,
    documentId,
  });
  return resultOf(row);
});

async function lockCertificate(ctx: OperationContext, id: Id): Promise<CertificateRow> {
  const [row] = await ctx.tx.select().from(timeOffCertificate)
    .where(and(eq(timeOffCertificate.organizationId, ctx.organization.id), eq(timeOffCertificate.id, id)))
    .for('update');
  if (!row) throw notFound('time_off_certificate');
  return row;
}

export interface ReviewCertificateInput extends CertificateFacts {
  readonly certificateId: Id;
  readonly decision: CertificateDecision;
  /** What is asked for, or why it is refused; required unless accepted. Never a diagnosis. */
  readonly note?: string | null;
  /** Attaches the certificate to an absence of the same relationship. */
  readonly absenceId?: Id | null;
}

/**
 * Reviews a certificate's administrative facts (send its version): accepted, needs information or
 * rejected. Accepting confirms a `reported` absence it justifies; the person is told, neutrally.
 */
export const reviewCertificate = defineCommand('time-off.reviewCertificate', async (ctx, input: ReviewCertificateInput): Promise<CertificateResult> => {
  const row = await lockCertificate(ctx, input.certificateId);
  ctx.expectVersion(row.version);
  await authorize(ctx, {
    capability: CERTIFICATES,
    subject: { personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
    classes: ['time', 'health_occupational'],
  });
  if (!isReviewable(row.reviewState)) throw refuse('domain_rule_violated', 'already_reviewed');
  const note = textOf(input.note, 1000);
  if (input.decision !== 'accepted' && !note) throw refuse('invalid_input', 'note_required', ['note']);
  checkFacts(input);
  const absenceId = input.absenceId ?? row.absenceId;
  let context: LeaveContext | null = null;
  if (absenceId) {
    context = await leaveContext(ctx, absenceId, { lock: true });
    if (context.absence.relationshipId !== row.relationshipId) throw refuse('invalid_input', 'other_relationship', ['absenceId']);
  }
  if (input.decision === 'accepted' && !context) throw refuse('invalid_input', 'absence_required', ['absenceId']);
  const [updated] = await ctx.tx.update(timeOffCertificate).set({
    reviewState: input.decision,
    reviewNote: note,
    absenceId,
    reviewedAt: ctx.clock.now(),
    reviewedBy: actorId(ctx),
    ...(input.issuedOn !== undefined ? { issuedOn: input.issuedOn ? LocalDate.parse(input.issuedOn) : null } : {}),
    ...(input.daysRecommended !== undefined ? { daysRecommended: input.daysRecommended } : {}),
    ...(input.periodFrom !== undefined ? { periodFrom: input.periodFrom ? LocalDate.parse(input.periodFrom) : null } : {}),
    ...(input.periodTo !== undefined ? { periodTo: input.periodTo ? LocalDate.parse(input.periodTo) : null } : {}),
    ...(input.issuerName !== undefined ? { issuerName: textOf(input.issuerName, 200) } : {}),
    ...(input.issuerRegistration !== undefined ? { issuerRegistration: textOf(input.issuerRegistration, 60) } : {}),
    version: row.version + 1,
  }).where(eq(timeOffCertificate.id, row.id)).returning();
  await recordAuditEvent(ctx, {
    action: `time-off.certificate.${input.decision}`,
    subject: subjectOf(row),
    changes: [{ table: timeOffCertificate, id: row.id, fields: [timeOffCertificate.reviewState, timeOffCertificate.reviewNote, timeOffCertificate.absenceId] }],
  });
  if (input.decision === 'accepted' && context) await confirmReported(ctx, context);
  if (absenceId && absenceId !== row.absenceId) await syncCertificateRetention(ctx, absenceId);
  await emit(ctx, {
    type: leaveUpdateType,
    recipients: [{ personId: row.personId }],
    subject: { kind: certificateKind, id: row.id, personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
    key: `certificate-reviewed:${row.id}:${updated!.version}`,
  });
  return resultOf(updated!);
});

/**
 * A short-lived link to a certificate's file, for the reviewer, with the reason the access log
 * keeps. Refused without `huvela.time_off.certificates_review` and a Grant carrying
 * `health_clinical` over the person; the file's reference is itself clinical, so the read that finds
 * it is the access-logged one.
 */
export const openCertificateFile = defineQuery('time-off.openCertificateFile', async (ctx, input: { certificateId: Id; reason: string }): Promise<ReadLink> => {
  const reason = input.reason?.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  const [row] = await readWithAccess<{ id: Id; documentId: Id | null }>(ctx, {
    capability: CERTIFICATES,
    clinicalGrantsOnly: await usesClinicalReviewOnly(ctx),
    subjectKind: certificateKind,
    subject: { person: timeOffCertificate.personId, relationship: timeOffCertificate.relationshipId, legalEntity: timeOffCertificate.legalEntityId },
    tables: timeOffCertificate,
    reason,
    query: ({ where, select }) => ctx.tx.select({ id: timeOffCertificate.id, documentId: timeOffCertificate.documentId, ...select }).from(timeOffCertificate)
      .where(and(eq(timeOffCertificate.organizationId, ctx.organization.id), eq(timeOffCertificate.id, input.certificateId), where)) as unknown as Promise<{ id: Id; documentId: Id | null }[]>,
  });
  if (!row) throw notFound('time_off_certificate');
  if (row.accessHidden.includes('documentId')) throw refuse('no_access', 'clinical_grant_required');
  if (!row.documentId) throw refuse('domain_rule_violated', 'no_file');
  const document = await getDocument(ctx, { id: row.documentId, reason });
  const version = document.versions.find(item => item.state === 'issued') ?? document.versions.find(item => item.state !== 'rejected');
  if (!version) throw refuse('domain_rule_violated', 'no_file');
  return readLink(ctx, { versionId: version.id, inline: true, reason });
});

/**
 * Who may read the file attached to a certificate (the documents kernel asks through the subject
 * authorizer `registration.ts` registers): the person themself under the self rule with the
 * clinical class's Permission, or a holder of `huvela.time_off.certificates_review` whose Grant
 * carries `health_clinical` over the person. Nobody else, whatever their documents Grants say.
 */
export async function certificateFileDecision(ctx: OperationContext, input: { readonly subjectId: Id }): Promise<'allowed' | 'denied'> {
  const clinicalOnly = await usesClinicalReviewOnly(ctx);
  const read = (capability: typeof CERTIFICATES | typeof SELF) => readWithAccess<{ id: Id; documentId: Id | null }>(ctx, {
    capability,
    subjectKind: certificateKind,
    subject: { person: timeOffCertificate.personId, relationship: timeOffCertificate.relationshipId, legalEntity: timeOffCertificate.legalEntityId },
    tables: timeOffCertificate,
    ...(capability === SELF ? { selfOnly: true } : {}),
    ...(capability === CERTIFICATES && clinicalOnly ? { clinicalGrantsOnly: true } : {}),
    query: ({ where, select }) => ctx.tx.select({ id: timeOffCertificate.id, documentId: timeOffCertificate.documentId, ...select }).from(timeOffCertificate)
      .where(and(eq(timeOffCertificate.organizationId, ctx.organization.id), eq(timeOffCertificate.id, input.subjectId), where)) as unknown as Promise<{ id: Id; documentId: Id | null }[]>,
  });
  for (const capability of [CERTIFICATES, SELF] as const) {
    if (!ctx.can(capability)) continue;
    const [row] = await read(capability);
    if (row && !row.accessHidden.includes('documentId')) return 'allowed';
  }
  return 'denied';
}

async function clinicalRecordOf(ctx: OperationContext, absenceId: Id) {
  const [row] = await ctx.tx.select().from(timeOffClinicalRecord)
    .where(and(eq(timeOffClinicalRecord.organizationId, ctx.organization.id), eq(timeOffClinicalRecord.absenceId, absenceId)))
    .for('update');
  return row ?? null;
}

async function authorizeClinical(ctx: OperationContext, context: LeaveContext): Promise<void> {
  await authorize(ctx, {
    capability: CERTIFICATES,
    subject: { personId: context.absence.personId, relationshipId: context.absence.relationshipId, legalEntityId: context.absence.legalEntityId },
    classes: ['health_clinical'],
  });
}

/** Writes the absence's clinical record (one per absence), creating it on first use. */
async function writeClinical(ctx: CommandContext, context: LeaveContext, values: Partial<typeof timeOffClinicalRecord.$inferInsert>): Promise<void> {
  const existing = await clinicalRecordOf(ctx, context.absence.id);
  const { absence } = context;
  if (existing) {
    await ctx.tx.update(timeOffClinicalRecord).set({ ...values, recordedBy: actorId(ctx), version: existing.version + 1 }).where(eq(timeOffClinicalRecord.id, existing.id));
  }
  else {
    await ctx.tx.insert(timeOffClinicalRecord).values({
      organizationId: ctx.organization.id,
      personId: absence.personId,
      relationshipId: absence.relationshipId,
      legalEntityId: absence.legalEntityId,
      absenceId: absence.id,
      recordedBy: actorId(ctx),
      ...values,
    });
  }
  const id = existing?.id ?? (await clinicalRecordOf(ctx, absence.id))!.id;
  await recordAuditEvent(ctx, {
    action: 'time-off.clinical_record.written',
    subject: { kind: clinicalRecordKind, id, personId: absence.personId, legalEntityId: absence.legalEntityId, employmentRelationshipId: absence.relationshipId },
    changes: [{ table: timeOffClinicalRecord, id, fields: [timeOffClinicalRecord.diagnosisCode, timeOffClinicalRecord.diagnosisAuthorised, timeOffClinicalRecord.continuesAbsenceId] }],
  });
}

/** Records the diagnosis code with the patient's express authorisation, or clears it. Never required. */
export const recordClinicalDetails = defineCommand('time-off.recordClinicalDetails', async (ctx, input: { absenceId: Id; diagnosisCode: string | null; diagnosisAuthorised: boolean }): Promise<{ absenceId: Id }> => {
  const context = await leaveContext(ctx, input.absenceId, { lock: true });
  await authorizeClinical(ctx, context);
  const code = textOf(input.diagnosisCode, 20);
  if (code !== null && !input.diagnosisAuthorised) throw refuse('invalid_input', 'diagnosis_needs_authorisation', ['diagnosisAuthorised']);
  await writeClinical(ctx, context, { diagnosisCode: code, diagnosisAuthorised: code !== null && input.diagnosisAuthorised });
  return { absenceId: context.absence.id };
});

/**
 * Links an absence to an earlier spell of the same cause ("continues absence X"), or removes the
 * link. Only a holder of clinical access does it; the employer-paid days the chain already used are
 * recomputed by the pack, stored on the absence, and the absence is re-treated.
 */
export const linkContinuation = defineCommand('time-off.linkContinuation', async (ctx, input: { absenceId: Id; continuesAbsenceId: Id | null }): Promise<{ absenceId: Id; employerPaidDaysUsed: number }> => {
  const context = await leaveContext(ctx, input.absenceId, { lock: true });
  await authorizeClinical(ctx, context);
  const { absence } = context;
  if (!isSickness(absence.category)) throw refuse('invalid_input', 'not_a_sickness', ['absenceId']);
  let used = 0;
  if (input.continuesAbsenceId) {
    if (input.continuesAbsenceId === absence.id) throw refuse('invalid_input', 'self_link', ['continuesAbsenceId']);
    const spells = await chainOf(ctx, input.continuesAbsenceId, absence.relationshipId);
    if (spells.length === 0) throw refuse('invalid_input', 'not_an_earlier_spell', ['continuesAbsenceId']);
    const leaves = leavesOf(context.entity, absence.startsOn);
    used = leaves ? leaves.employerPaidDaysUsed(spells, absence.startsOn).days : 0;
  }
  await writeClinical(ctx, context, { continuesAbsenceId: input.continuesAbsenceId });
  if (used !== absence.employerPaidDaysUsed) {
    const [updated] = await ctx.tx.update(timeOffAbsence).set({ employerPaidDaysUsed: used, version: absence.version + 1 })
      .where(eq(timeOffAbsence.id, absence.id)).returning();
    await recordAuditEvent(ctx, {
      action: 'time-off.absence.employer_days_used',
      subject: { kind: 'time_off_absence', id: absence.id, personId: absence.personId, legalEntityId: absence.legalEntityId, employmentRelationshipId: absence.relationshipId },
      changes: [{ table: timeOffAbsence, id: absence.id, fields: [{ column: timeOffAbsence.employerPaidDaysUsed, from: absence.employerPaidDaysUsed, to: used }] }],
    });
    const fresh: LeaveContext = { ...context, absence: updated! };
    const split = splitOf(fresh, await benefitCaseOf(ctx, absence.id));
    if (split) await retreatAbsence(ctx, fresh, split.stretches, REASONS.continuation);
  }
  return { absenceId: absence.id, employerPaidDaysUsed: used };
});

/** The earlier spells of a chain, from the linked one back through its own links, ended before the next. */
async function chainOf(ctx: OperationContext, firstId: Id, relationshipId: Id): Promise<{ startsOn: LocalDate; endsOn: LocalDate }[]> {
  const spells: { startsOn: LocalDate; endsOn: LocalDate }[] = [];
  const seen = new Set<Id>();
  let next: Id | null = firstId;
  while (next && !seen.has(next) && spells.length < 24) {
    seen.add(next);
    const [row] = await ctx.tx.select({
      startsOn: timeOffAbsence.startsOn,
      endsOn: timeOffAbsence.endsOn,
      relationshipId: timeOffAbsence.relationshipId,
      category: timeOffAbsence.category,
      state: timeOffAbsence.state,
      continues: timeOffClinicalRecord.continuesAbsenceId,
    }).from(timeOffAbsence)
      .leftJoin(timeOffClinicalRecord, and(eq(timeOffClinicalRecord.organizationId, timeOffAbsence.organizationId), eq(timeOffClinicalRecord.absenceId, timeOffAbsence.id)))
      .where(and(eq(timeOffAbsence.organizationId, ctx.organization.id), eq(timeOffAbsence.id, next)));
    if (!row || row.relationshipId !== relationshipId || !isSickness(row.category) || row.endsOn === null || row.state === 'cancelled' || row.state === 'dismissed') break;
    spells.push({ startsOn: row.startsOn, endsOn: row.endsOn });
    next = row.continues ?? null;
  }
  return spells;
}

// ---------------------------------------------------------------------------------------------
// The reviewer's queue

export interface CertificateQueueItem {
  readonly id: Id;
  readonly personId: Id;
  readonly relationshipId: Id;
  readonly personName: string;
  readonly absenceId: Id | null;
  readonly absenceStartsOn: LocalDate | null;
  readonly absenceEndsOn: LocalDate | null;
  readonly receivedAt: string;
  readonly submittedBy: 'self' | 'manager' | 'hr';
  readonly issuedOn: LocalDate | null;
  readonly daysRecommended: number | null;
  readonly periodFrom: LocalDate | null;
  readonly periodTo: LocalDate | null;
  readonly issuerName: string | null;
  readonly issuerRegistration: string | null;
  readonly reviewState: CertificateReviewState;
  readonly reviewNote: string | null;
  readonly hasFile: boolean;
  /** The certificate says more days than the absence records: HR may have to extend it. */
  readonly beyondRecordedEnd: boolean;
  /**
   * A neutral review item for the clinical reviewer: another sickness of this relationship ended
   * within the aggregation window before this one started and the two are not linked.
   */
  readonly earlierSpellNearby: boolean;
  readonly version: number;
}

export interface CertificateQueue {
  readonly items: readonly CertificateQueueItem[];
  readonly total: number;
}

const AGGREGATION_HINT_DAYS = 60;

type QueueRow = {
  id: Id;
  personId: Id;
  relationshipId: Id;
  absenceId: Id | null;
  absenceStartsOn: LocalDate | null;
  absenceEndsOn: LocalDate | null;
  receivedAt: string;
  submittedBy: 'self' | 'manager' | 'hr';
  issuedOn: LocalDate | null;
  daysRecommended: number | null;
  periodFrom: LocalDate | null;
  periodTo: LocalDate | null;
  issuerName: string | null;
  issuerRegistration: string | null;
  reviewState: CertificateReviewState;
  reviewNote: string | null;
  hasFile: boolean;
  earlierSpellNearby: boolean;
  version: number;
};

/** The reviewer's queue: open certificates first (received, needing information), newest first. */
export const certificateQueue = defineQuery('time-off.certificateQueue', async (ctx, input: { state?: 'open' | CertificateReviewState | null; limit?: number }): Promise<CertificateQueue> => {
  const state = input.state ?? 'open';
  const limit = Math.min(200, Math.max(1, input.limit ?? 100));
  const stateCondition = state === 'open'
    ? inArray(timeOffCertificate.reviewState, ['received', 'needs_information'])
    : eq(timeOffCertificate.reviewState, state);
  const earlier = sql<boolean>`exists (select 1 from ${timeOffAbsence} as earlier where earlier.organization_id = ${timeOffAbsence.organizationId}
    and earlier.relationship_id = ${timeOffAbsence.relationshipId} and earlier.id <> ${timeOffAbsence.id}
    and earlier.category in ('sickness', 'work_accident') and earlier.state in ('reported', 'confirmed')
    and earlier.ends_on < ${timeOffAbsence.startsOn} and earlier.ends_on >= ${timeOffAbsence.startsOn} - ${AGGREGATION_HINT_DAYS}::int
    and not exists (select 1 from ${timeOffClinicalRecord} where ${timeOffClinicalRecord.organizationId} = ${timeOffAbsence.organizationId}
      and ${timeOffClinicalRecord.absenceId} = ${timeOffAbsence.id} and ${timeOffClinicalRecord.continuesAbsenceId} is not null))`;
  const rows = await readWithAccess<QueueRow>(ctx, {
    capability: CERTIFICATES,
    subjectKind: certificateKind,
    subject: { person: timeOffCertificate.personId, relationship: timeOffCertificate.relationshipId, legalEntity: timeOffCertificate.legalEntityId },
    tables: [timeOffCertificate],
    fields: { absenceStartsOn: ['time'], absenceEndsOn: ['time'], hasFile: ['health_occupational'], earlierSpellNearby: ['health_clinical'] },
    describe: { state },
    query: ({ where, select }) => ctx.tx.select({
      id: timeOffCertificate.id,
      personId: timeOffCertificate.personId,
      relationshipId: timeOffCertificate.relationshipId,
      absenceId: timeOffCertificate.absenceId,
      absenceStartsOn: timeOffAbsence.startsOn,
      absenceEndsOn: sql<LocalDate | null>`coalesce(${timeOffAbsence.endsOn}, ${timeOffAbsence.expectedEnd})`,
      receivedAt: timeOffCertificate.receivedAt,
      submittedBy: timeOffCertificate.submittedBy,
      issuedOn: timeOffCertificate.issuedOn,
      daysRecommended: timeOffCertificate.daysRecommended,
      periodFrom: timeOffCertificate.periodFrom,
      periodTo: timeOffCertificate.periodTo,
      issuerName: timeOffCertificate.issuerName,
      issuerRegistration: timeOffCertificate.issuerRegistration,
      reviewState: timeOffCertificate.reviewState,
      reviewNote: timeOffCertificate.reviewNote,
      hasFile: sql<boolean>`${timeOffCertificate.documentId} is not null`,
      earlierSpellNearby: sql<boolean>`coalesce(${earlier}, false)`,
      version: timeOffCertificate.version,
      ...select,
    }).from(timeOffCertificate)
      .leftJoin(timeOffAbsence, and(eq(timeOffAbsence.organizationId, timeOffCertificate.organizationId), eq(timeOffAbsence.id, timeOffCertificate.absenceId)))
      .where(and(eq(timeOffCertificate.organizationId, ctx.organization.id), stateCondition, where))
      .orderBy(desc(timeOffCertificate.receivedAt), desc(timeOffCertificate.id))
      .limit(limit) as unknown as Promise<QueueRow[]>,
  });
  const visible = rows.filter(row => !row.accessHidden.includes('reviewState'));
  const names = await people(ctx).displayNames(ctx, { personIds: [...new Set(visible.map(row => row.personId!))], purpose: 'everyday' });
  const items = visible.map((row): CertificateQueueItem => {
    const end = row.absenceEndsOn ?? null;
    return {
      id: row.id,
      personId: row.personId!,
      relationshipId: row.relationshipId!,
      personName: names.get(row.personId!) ?? '',
      absenceId: row.absenceId ?? null,
      absenceStartsOn: row.absenceStartsOn ?? null,
      absenceEndsOn: end,
      receivedAt: row.receivedAt!,
      submittedBy: row.submittedBy!,
      issuedOn: row.issuedOn ?? null,
      daysRecommended: row.daysRecommended ?? null,
      periodFrom: row.periodFrom ?? null,
      periodTo: row.periodTo ?? null,
      issuerName: row.issuerName ?? null,
      issuerRegistration: row.issuerRegistration ?? null,
      reviewState: row.reviewState!,
      reviewNote: row.reviewNote ?? null,
      hasFile: row.hasFile ?? false,
      beyondRecordedEnd: end !== null && row.periodTo !== null && row.periodTo !== undefined && row.periodTo > end,
      earlierSpellNearby: row.earlierSpellNearby ?? false,
      version: row.version!,
    };
  });
  return { items, total: items.length };
});

/** Certificates of one absence, as the reader may see them (the leave panel of the absence page). */
export async function certificatesOfAbsence(ctx: OperationContext, absenceId: Id, capability: typeof CERTIFICATES | typeof SELF | typeof MANAGE | 'huvela.time_off.view'): Promise<CertificateQueueItem[]> {
  type Row = Omit<QueueRow, 'earlierSpellNearby'>;
  const rows = await readWithAccess<Row>(ctx, {
    capability,
    subjectKind: certificateKind,
    subject: { person: timeOffCertificate.personId, relationship: timeOffCertificate.relationshipId, legalEntity: timeOffCertificate.legalEntityId },
    tables: [timeOffCertificate],
    fields: { absenceStartsOn: ['time'], absenceEndsOn: ['time'], hasFile: ['health_occupational'] },
    ...(capability === SELF ? { selfOnly: true } : {}),
    query: ({ where, select }) => ctx.tx.select({
      id: timeOffCertificate.id,
      personId: timeOffCertificate.personId,
      relationshipId: timeOffCertificate.relationshipId,
      absenceId: timeOffCertificate.absenceId,
      absenceStartsOn: sql<LocalDate | null>`null`,
      absenceEndsOn: sql<LocalDate | null>`null`,
      receivedAt: timeOffCertificate.receivedAt,
      submittedBy: timeOffCertificate.submittedBy,
      issuedOn: timeOffCertificate.issuedOn,
      daysRecommended: timeOffCertificate.daysRecommended,
      periodFrom: timeOffCertificate.periodFrom,
      periodTo: timeOffCertificate.periodTo,
      issuerName: timeOffCertificate.issuerName,
      issuerRegistration: timeOffCertificate.issuerRegistration,
      reviewState: timeOffCertificate.reviewState,
      reviewNote: timeOffCertificate.reviewNote,
      hasFile: sql<boolean>`${timeOffCertificate.documentId} is not null`,
      version: timeOffCertificate.version,
      ...select,
    }).from(timeOffCertificate)
      .where(and(eq(timeOffCertificate.organizationId, ctx.organization.id), eq(timeOffCertificate.absenceId, absenceId), ne(timeOffCertificate.reviewState, 'rejected'), where))
      .orderBy(desc(timeOffCertificate.receivedAt)) as unknown as Promise<Row[]>,
  });
  return rows.filter(row => !row.accessHidden.includes('reviewState')).map(row => ({
    id: row.id,
    personId: row.personId!,
    relationshipId: row.relationshipId!,
    personName: '',
    absenceId: row.absenceId ?? null,
    absenceStartsOn: null,
    absenceEndsOn: null,
    receivedAt: row.receivedAt!,
    submittedBy: row.submittedBy!,
    issuedOn: row.issuedOn ?? null,
    daysRecommended: row.daysRecommended ?? null,
    periodFrom: row.periodFrom ?? null,
    periodTo: row.periodTo ?? null,
    issuerName: row.issuerName ?? null,
    issuerRegistration: row.issuerRegistration ?? null,
    reviewState: row.reviewState!,
    reviewNote: row.reviewNote ?? null,
    hasFile: row.hasFile ?? false,
    beyondRecordedEnd: false,
    earlierSpellNearby: false,
    version: row.version!,
  }));
}
