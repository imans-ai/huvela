/**
 * The personal data the `recognition` area holds, as Processing Registry declarations. Read by the
 * composition root.
 *
 * - `recognition.recognitions`: Recognitions given and received, their recipients' parts and the
 *   reports about them; class `internal_content`; basis legitimate interest after a balancing test
 *   the controller records; kept while both relationships are active plus 12 months
 *   (`recognition.recognitions`), and the message of one removed from every screen 90 days after it
 *   left (the item clock `recognition.removed_text`). The export returns what the
 *   Person gave, received and reported; the erase handler deletes what they gave, their part in
 *   what they received (and a Recognition left with no recipient) and their name on reports.
 * - `recognition.preferences`: what a Person chose about the Recognitions they receive and their
 *   work anniversary (the opt-out); legitimate interest with an opt-out; kept until changed,
 *   ending with the relationship. A birthday is the Directory's opt-in, held by the people area.
 *
 * The legal-basis notes of Celebrations per country are the packs' (`recognition.celebrationNotes`;
 * in Brazil, consent for the birthday and legitimate interest with an opt-out for the
 * anniversary), shown with the settings.
 */
import { and, eq, inArray, notInArray } from 'drizzle-orm';
import type { ErasureScope, ProcessingDeclaration } from '../../db/schema/columns';
import type { OperationContext } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { recognitionPreference, recognitionRecipient, recognitionRecognition, recognitionReport } from './schema';
import { RECOGNITIONS_ACTIVITY } from './signals';

async function exportRecognitions(ctx: OperationContext, personId: Id) {
  const organization = ctx.organization.id;
  const given = await ctx.tx.select({ id: recognitionRecognition.id, givenAt: recognitionRecognition.givenAt, value: recognitionRecognition.valueCode, message: recognitionRecognition.message, state: recognitionRecognition.state })
    .from(recognitionRecognition)
    .where(and(eq(recognitionRecognition.organizationId, organization), eq(recognitionRecognition.authorPersonId, personId)));
  const received = await ctx.tx.select({ id: recognitionRecognition.id, givenAt: recognitionRecognition.givenAt, value: recognitionRecognition.valueCode, message: recognitionRecognition.message, publication: recognitionRecipient.publication })
    .from(recognitionRecipient)
    .innerJoin(recognitionRecognition, and(eq(recognitionRecognition.organizationId, recognitionRecipient.organizationId), eq(recognitionRecognition.id, recognitionRecipient.recognitionId)))
    .where(and(eq(recognitionRecipient.organizationId, organization), eq(recognitionRecipient.personId, personId)));
  const reported = await ctx.tx.select({ recognitionId: recognitionReport.recognitionId, reason: recognitionReport.reason, note: recognitionReport.note, reportedAt: recognitionReport.reportedAt })
    .from(recognitionReport)
    .where(and(eq(recognitionReport.organizationId, organization), eq(recognitionReport.reporterPersonId, personId)));
  return { given, received, reported };
}

async function eraseRecognitions(ctx: OperationContext, personId: Id, _scope: ErasureScope) {
  const organization = ctx.organization.id;
  // Recognitions are the Person's whatever the Legal Entity: they belong to the Organization.
  await ctx.tx.delete(recognitionRecipient).where(and(eq(recognitionRecipient.organizationId, organization), eq(recognitionRecipient.personId, personId)));
  await ctx.tx.update(recognitionReport).set({ reporterPersonId: null, note: null })
    .where(and(eq(recognitionReport.organizationId, organization), eq(recognitionReport.reporterPersonId, personId)));
  const withParts = ctx.tx.select({ id: recognitionRecipient.recognitionId }).from(recognitionRecipient).where(eq(recognitionRecipient.organizationId, organization));
  const authored = ctx.tx.select({ id: recognitionRecognition.id }).from(recognitionRecognition)
    .where(and(eq(recognitionRecognition.organizationId, organization), eq(recognitionRecognition.authorPersonId, personId)));
  const orphans = ctx.tx.select({ id: recognitionRecognition.id }).from(recognitionRecognition)
    .where(and(eq(recognitionRecognition.organizationId, organization), notInArray(recognitionRecognition.id, withParts)));
  for (const gone of [authored, orphans]) {
    const ids = (await gone).map(row => row.id);
    if (ids.length === 0) continue;
    await ctx.tx.delete(recognitionReport).where(and(eq(recognitionReport.organizationId, organization), inArray(recognitionReport.recognitionId, ids)));
    await ctx.tx.delete(recognitionRecipient).where(and(eq(recognitionRecipient.organizationId, organization), inArray(recognitionRecipient.recognitionId, ids)));
    await ctx.tx.delete(recognitionRecognition).where(and(eq(recognitionRecognition.organizationId, organization), inArray(recognitionRecognition.id, ids)));
  }
}

export const privacy = [
  {
    activity: RECOGNITIONS_ACTIVITY,
    purposeKey: 'huvela.recognition.privacy.recognitions',
    dataClasses: ['internal_content'],
    tables: [recognitionRecognition, recognitionRecipient, recognitionReport],
    legalBasis: 'legitimate_interest',
    retention: 'recognition.recognitions',
    async export(ctx: OperationContext, personId: Id) {
      return exportRecognitions(ctx, personId);
    },
    async erase(ctx: OperationContext, personId: Id, scope: ErasureScope) {
      await eraseRecognitions(ctx, personId, scope);
    },
  },
  {
    activity: 'recognition.preferences',
    purposeKey: 'huvela.recognition.privacy.preferences',
    dataClasses: ['internal_content'],
    tables: [recognitionPreference],
    legalBasis: 'legitimate_interest',
    retention: 'recognition.preferences',
    async export(ctx: OperationContext, personId: Id) {
      const rows = await ctx.tx.select({ show: recognitionPreference.show, anniversary: recognitionPreference.anniversary }).from(recognitionPreference)
        .where(and(eq(recognitionPreference.organizationId, ctx.organization.id), eq(recognitionPreference.personId, personId)));
      return { preferences: rows };
    },
    async erase(ctx: OperationContext, personId: Id) {
      await ctx.tx.delete(recognitionPreference).where(and(eq(recognitionPreference.organizationId, ctx.organization.id), eq(recognitionPreference.personId, personId)));
    },
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
