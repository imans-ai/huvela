/**
 * What the `leaves` group holds about a Person, for an access request (export), and how it is
 * disposed of (erase, called only by the privacy module's disposal path, inside it, for one Legal
 * Entity's record). A person's export includes their own certificates' administrative facts and
 * the reference to their file, their cases and their protections; the clinical record is exported
 * to the person as well (it is about them), the diagnosis only when they authorised it. Certificates
 * are disposed of per Absence as well as per Person (`eraseCertificates`).
 */
import { and, asc, eq } from 'drizzle-orm';
import type { ErasureScope } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { eraseAttachedDocuments } from '../../../kernel/documents';
import type { Id } from '../../../kernel/ids';
import { absenceKind } from '../absences/kinds';
import { certificateKind } from './kinds';
import { timeOffBenefitCase, timeOffCertificate, timeOffClinicalRecord, timeOffParentalLeave, timeOffProtectionFact, timeOffReturnCase } from './schema';

const without = (row: object, keys: readonly string[]) => Object.fromEntries(Object.entries(row).filter(([key]) => !keys.includes(key)));
const HIDDEN = ['organizationId', 'submittedByUserId', 'reviewedBy', 'recordedBy', 'confirmedBy'];

export async function exportCertificates(ctx: OperationContext, personId: Id) {
  const certificates = await ctx.tx.select().from(timeOffCertificate)
    .where(and(eq(timeOffCertificate.organizationId, ctx.organization.id), eq(timeOffCertificate.personId, personId)))
    .orderBy(asc(timeOffCertificate.receivedAt));
  const clinical = await ctx.tx.select().from(timeOffClinicalRecord)
    .where(and(eq(timeOffClinicalRecord.organizationId, ctx.organization.id), eq(timeOffClinicalRecord.personId, personId)))
    .orderBy(asc(timeOffClinicalRecord.createdAt));
  return {
    certificates: certificates.map(row => without(row, HIDDEN)),
    clinical: clinical.map(row => ({ ...without(row, HIDDEN), diagnosisCode: row.diagnosisAuthorised ? row.diagnosisCode : null })),
  };
}

/**
 * Disposes of certificates: the Person's at the Legal Entity, or, for the record instance of one
 * Absence (`./retention.ts`), that absence's certificates and clinical record only. The certificate
 * files go with them, through the documents kernel's disposal-only deletion.
 */
export async function eraseCertificates(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  if (scope.instance && scope.instance.kind !== absenceKind) return;
  const absenceId = scope.instance?.id ?? null;
  const where = (table: typeof timeOffCertificate | typeof timeOffClinicalRecord) => and(
    eq(table.organizationId, ctx.organization.id),
    eq(table.personId, personId),
    eq(table.legalEntityId, scope.legalEntityId),
    ...(absenceId === null ? [] : [eq(table.absenceId, absenceId)]),
  );
  const certificates = await ctx.tx.select({ id: timeOffCertificate.id }).from(timeOffCertificate).where(where(timeOffCertificate));
  await eraseAttachedDocuments(ctx, { subjectKind: certificateKind, subjectIds: certificates.map(row => row.id) });
  await ctx.tx.delete(timeOffClinicalRecord).where(where(timeOffClinicalRecord));
  await ctx.tx.delete(timeOffCertificate).where(where(timeOffCertificate));
}

export async function exportCases(ctx: OperationContext, personId: Id) {
  const of = async <T extends typeof timeOffBenefitCase | typeof timeOffReturnCase | typeof timeOffParentalLeave | typeof timeOffProtectionFact>(table: T) =>
    (await ctx.tx.select().from(table as typeof timeOffBenefitCase)
      .where(and(eq(table.organizationId, ctx.organization.id), eq(table.personId, personId)))
      .orderBy(asc(table.createdAt))).map(row => without(row, HIDDEN));
  return {
    benefitCases: await of(timeOffBenefitCase),
    returnCases: await of(timeOffReturnCase),
    parentalLeaves: await of(timeOffParentalLeave),
    protections: await of(timeOffProtectionFact),
  };
}

export async function eraseCases(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  for (const table of [timeOffBenefitCase, timeOffReturnCase, timeOffParentalLeave, timeOffProtectionFact] as const) {
    await ctx.tx.delete(table as typeof timeOffBenefitCase).where(and(eq(table.organizationId, ctx.organization.id), eq(table.personId, personId), eq(table.legalEntityId, scope.legalEntityId)));
  }
}
