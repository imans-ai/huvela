import { and, eq } from 'drizzle-orm';
import { defineQuery } from '../../../kernel/http';
import { notFound } from '../requests/errors';
import { agentReach } from '../requests/keys';
import type { IssuedLetterView } from '../requests/letters';
import { servicesIssuedLetter, servicesRequest } from '../requests/schema';

/** A number identifies a letter. The Desk's two keys and conflict check still decide access. */
export const lookupIssuedDocument = defineQuery('services.lookupIssuedDocument', async (ctx, input: { number: string }): Promise<IssuedLetterView> => {
  const number = input.number.trim();
  if (ctx.actor.kind !== 'user' || !/^HR-\d{4}\/\d{6,}$/.test(number)) throw notFound();
  const letter = servicesIssuedLetter;
  const request = servicesRequest;
  const [found] = await ctx.tx.select({ letter, request }).from(letter)
    .innerJoin(request, and(eq(request.organizationId, letter.organizationId), eq(request.id, letter.requestId)))
    .where(and(eq(letter.organizationId, ctx.organization.id), eq(letter.number, number)));
  if (!found || !(await agentReach(ctx, [found.request])).has(found.request.id)) throw notFound();
  return { requestId: found.request.id, number, documentId: found.letter.documentId, versionId: found.letter.documentVersionId };
});
