/**
 * Compensation Letters. At approval a letter is generated for every changed row (`generateLetter`)
 * and kept with the review, readable by the communicator and compensation; when the row lands
 * (`deliverLetter`) it is stored as the Person's Document of type `compensation_letter` and their
 * acknowledgement is asked, which never gates pay. The range is in the letter only where its
 * structure shares it with the person (`own_range`). Internal to the group.
 */
import { and, eq } from 'drizzle-orm';
import { linkedUserOf } from '../../../kernel/access';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { requestAcceptanceFor, storeDocumentFor } from '../../../kernel/documents';
import { listJobs } from '../../org';
import { rangeFor, readCompensationSettings } from '../structures';
import { increasePercent } from './domain/guidance';
import { renderLetter } from './domain/letter';
import { participantKind } from './kinds';
import { type AuthorizedRowPayload, compensationReviewLetter } from './schema';
import type { ParticipantRow, ReviewRow } from './store';

/** The document type a letter is stored under (a starter item of the documents Catalog). */
export const LETTER_DOCUMENT_TYPE = 'compensation_letter';

/** The locale letters are written in until the server knows the Person's own (as performance's Result Document). */
const LETTER_LOCALE = 'pt-br';

type LetterRow = typeof compensationReviewLetter.$inferSelect;

/** Generates (or regenerates) the letter of an approved row. */
export async function generateLetter(ctx: CommandContext, review: ReviewRow, row: ParticipantRow, payload: AuthorizedRowPayload): Promise<Id> {
  const names = await people(ctx).displayNames(ctx, { personIds: [row.personId], purpose: 'formal' });
  const jobs = new Map((await listJobs(ctx, { on: review.effectiveDate, includeInactive: true })).map(job => [job.id, job.title]));
  const newAmount = row.newAmount ?? payload.currentAmount;
  let range: { min: string; max: string } | null = null;
  if (row.newJobId === null) {
    const found = await rangeFor(ctx, { subject: { relationshipId: row.relationshipId }, date: review.effectiveDate });
    if (found.status === 'found' && found.audiences.includes('own_range')) range = { min: found.min, max: found.max };
  }
  const html = renderLetter({
    personName: names.get(row.personId) ?? '',
    reviewName: review.name,
    effectiveDate: review.effectiveDate,
    currency: row.currency ?? '',
    currentPay: payload.currentAmount,
    newPay: newAmount,
    increasePercent: increasePercent(payload.currentAmount, newAmount),
    jobTitle: row.baseline.jobId ? jobs.get(row.baseline.jobId) ?? null : null,
    newJobTitle: row.newJobId ? jobs.get(row.newJobId) ?? null : null,
    range,
  }, LETTER_LOCALE, (await readCompensationSettings(ctx)).letter);
  const [existing] = await ctx.tx.select().from(compensationReviewLetter)
    .where(and(eq(compensationReviewLetter.organizationId, ctx.organization.id), eq(compensationReviewLetter.participantId, row.id)));
  if (existing) {
    if (existing.deliveredAt === null) {
      await ctx.tx.update(compensationReviewLetter).set({ html })
        .where(and(eq(compensationReviewLetter.organizationId, ctx.organization.id), eq(compensationReviewLetter.id, existing.id)));
    }
    return existing.id;
  }
  const [inserted] = await ctx.tx.insert(compensationReviewLetter).values({
    organizationId: ctx.organization.id,
    reviewId: review.id,
    participantId: row.id,
    personId: row.personId,
    relationshipId: row.relationshipId,
    legalEntityId: row.legalEntityId,
    locale: LETTER_LOCALE,
    html,
  }).returning({ id: compensationReviewLetter.id });
  return inserted!.id;
}

/** Stores a landed row's letter as the Person's Document and asks their acknowledgement; once. */
export async function deliverLetter(ctx: CommandContext, review: ReviewRow, row: ParticipantRow): Promise<LetterRow | null> {
  const [letter] = await ctx.tx.select().from(compensationReviewLetter)
    .where(and(eq(compensationReviewLetter.organizationId, ctx.organization.id), eq(compensationReviewLetter.participantId, row.id)));
  if (!letter || letter.deliveredAt !== null) return letter ?? null;
  const document = await storeDocumentFor(ctx, {
    type: LETTER_DOCUMENT_TYPE,
    personId: row.personId,
    relationshipId: row.relationshipId,
    legalEntityId: row.legalEntityId,
    subject: { kind: participantKind, id: row.id },
    dataClass: 'compensation',
    title: review.name,
    file: { name: `compensation-letter-${row.id}.html`, bytes: new TextEncoder().encode(letter.html), generated: 'text/html' },
  });
  if ((await linkedUserOf(ctx, row.personId)) !== null) {
    await requestAcceptanceFor(ctx, {
      documentId: document.id,
      personId: row.personId,
      relationshipId: row.relationshipId,
      level: 'acknowledgement',
      subject: { kind: participantKind, id: row.id },
    });
  }
  const [delivered] = await ctx.tx.update(compensationReviewLetter)
    .set({ documentId: document.id, deliveredAt: ctx.clock.now() })
    .where(and(eq(compensationReviewLetter.organizationId, ctx.organization.id), eq(compensationReviewLetter.id, letter.id)))
    .returning();
  return delivered ?? null;
}
