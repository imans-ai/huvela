import { myAcceptances, requestAcceptanceFor, storeDocumentFor } from '../../kernel/documents';
import type { CommandContext } from '../../kernel/http';
import type { Id } from '../../kernel/ids';

const escape = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/** The Documents inbox handles preview, signature and authentication. */
export async function prepareBenefitSignature(ctx: CommandContext, input: {
  personId: Id; relationshipId: Id; reference: string; title: string; text: readonly string[]; dataClass?: 'personal_identity' | 'payroll_financial';
}) {
  const requests = await myAcceptances(ctx, {});
  const existing = [...requests.accepted, ...requests.pending].find(row => row.agreedValue === input.reference && row.level === 'simple_signature');
  if (existing) return { requestId: existing.id, signed: existing.state === 'accepted' };
  const html = `<!doctype html><meta charset="utf-8"><title>${escape(input.title)}</title><h1>${escape(input.title)}</h1>${input.text.map(line => `<p>${escape(line)}</p>`).join('')}`;
  const document = await storeDocumentFor(ctx, { type: 'other', relationshipId: input.relationshipId, title: input.title,
    dataClass: input.dataClass ?? 'payroll_financial', file: { name: 'benefit-signature.html', bytes: Buffer.from(html), generated: 'text/html' } });
  const request = await requestAcceptanceFor(ctx, { documentId: document.id, personId: input.personId, relationshipId: input.relationshipId,
    level: 'simple_signature', agreedValue: input.reference });
  return { requestId: request.id, signed: false };
}

export async function signedBenefitReference(ctx: CommandContext, reference: string) {
  const { accepted } = await myAcceptances(ctx, {});
  return accepted.find(row => row.agreedValue === reference && row.level === 'simple_signature')?.acceptance?.id;
}
