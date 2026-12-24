import { defineMergeField, generateDocumentFor, storeDocumentFor, templatesOfType } from '../../../kernel/documents';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { type OfferTerms, refuse } from './terms';

const TYPE = 'generated_letter';
const CLASS = 'candidate_pay';
const key = 'huvela.recruiting.offers';
export const offerFields = ['pay', 'start', 'expiry', 'extras', 'conditions'].map(field => defineMergeField({ key: `offer.${field}`, labelKey: `${key}.${field}`, dataClass: CLASS }));
const escape = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const anchors = (offerId: Id, personId: Id, legalEntityId: Id) => ({ personId, legalEntityId, subject: { kind: 'recruiting_offer', id: offerId } });

export async function writeLetter(ctx: CommandContext, offerId: Id, personId: Id, opening: string, terms: OfferTerms): Promise<Id> {
  const input = anchors(offerId, personId, terms.legalEntityId);
  const values: Record<string, string> = {
    'offer.pay': `${terms.currency} ${terms.amount} / ${terms.payPeriod}`, 'offer.start': terms.start,
    'offer.expiry': terms.expiresOn, 'offer.extras': terms.extras ?? '', 'offer.conditions': terms.conditions ?? '',
  };
  const custom = (await templatesOfType(ctx, { type: TYPE })).find(template => template.code === 'recruiting_offer');
  if (custom) {
    const used = Object.fromEntries(Object.entries(values).filter(([field]) => custom.fields.includes(field)));
    const document = await generateDocumentFor(ctx, { ...input, templateId: custom.templateId, templateVersionId: custom.versionId, values: used });
    if (document.dataClass !== CLASS) throw refuse('domain_rule_violated', 'letter_class_invalid');
    return document.id;
  }
  const person = (await people(ctx).displayNames(ctx, { personIds: [personId], purpose: 'everyday' })).get(personId) ?? '';
  const english = terms.currency !== 'BRL';
  const title = english ? 'Employment offer' : 'Proposta de trabalho';
  const note = english ? 'This offer is subject to the conditions listed below.' : 'Esta proposta está sujeita às condições indicadas abaixo.';
  const paragraphs = [person, opening, note, ...Object.values(values)].map(value => `<p>${escape(value)}</p>`).join('');
  const html = `<!doctype html><html lang="${english ? 'en' : 'pt-BR'}"><meta charset="utf-8"><title>${title}</title><h1>${title}</h1>${paragraphs}</html>`;
  return (await storeDocumentFor(ctx, { ...input, type: TYPE, dataClass: CLASS, title,
    file: { name: 'recruiting-offer.html', bytes: new TextEncoder().encode(html), generated: 'text/html' } })).id;
}

export async function storeEvidence(ctx: CommandContext, offerId: Id, personId: Id, terms: OfferTerms, evidence: { name: string; bytes: Uint8Array }): Promise<Id> {
  if (!evidence || !evidence.name.toLowerCase().endsWith('.pdf') || new TextDecoder().decode(evidence.bytes.subarray(0, 5)) !== '%PDF-') {
    throw refuse('invalid_input', 'evidence_pdf_required', ['evidence']);
  }
  return (await storeDocumentFor(ctx, { ...anchors(offerId, personId, terms.legalEntityId), type: TYPE, dataClass: CLASS, file: evidence })).id;
}
