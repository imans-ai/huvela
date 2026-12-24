/**
 * The Term of Responsibility of a Delivery and the receipt of a Return, rendered as self-contained,
 * escaped HTML that the `documents` kernel stores as a generated, issued version. Pure: the caller
 * gathers the facts. The wording states custody and care only; it says nothing about charges or
 * deductions (ADR 0083), and a Charge Referral is never implied by signing it. The language follows
 * the Legal Entity's (pt-BR, es, otherwise en).
 */
import type { LocalDate } from '../../../../kernel/time';
import type { Condition } from './model';

export type TermLanguage = 'pt-BR' | 'en' | 'es';

export interface DocumentItem {
  readonly type: string;
  readonly tag: string | null;
  readonly serialNumber: string | null;
  readonly model: string | null;
  readonly quantity: number;
  readonly accessories: string | null;
  readonly condition: Condition;
}

export interface TermFacts {
  readonly language: TermLanguage;
  readonly holderName: string;
  readonly registrationNumber: string | null;
  readonly legalEntityName: string;
  readonly date: LocalDate;
  readonly place: string | null;
  readonly arrangement: string | null;
  readonly items: readonly DocumentItem[];
}

export interface ReceiptFacts {
  readonly language: TermLanguage;
  readonly holderName: string;
  readonly legalEntityName: string;
  readonly date: LocalDate;
  readonly receivedBy: string;
  readonly reason: string;
  readonly items: readonly DocumentItem[];
  readonly notes: string | null;
}

const COPY = {
  'pt-BR': {
    termTitle: 'Termo de responsabilidade pela guarda de equipamentos',
    signature: 'Assinatura do responsável e data',
    receiptTitle: 'Recibo de devolução de equipamentos',
    holder: 'Responsável',
    registration: 'Matrícula',
    employer: 'Empregador',
    date: 'Data',
    place: 'Local',
    arrangement: 'Regime de trabalho',
    receivedBy: 'Recebido por',
    reason: 'Motivo',
    notes: 'Observações',
    columns: ['Item', 'Etiqueta', 'Número de série', 'Modelo', 'Qtd.', 'Acessórios', 'Estado'],
    termText: 'Declaro ter recebido os itens abaixo, no estado indicado, para uso no trabalho, e me comprometo a zelar por eles e a devolvê-los quando solicitado ou ao fim do vínculo.',
    receiptText: 'Os itens abaixo foram devolvidos e recebidos no estado indicado. Este recibo é seu.',
    conditions: { good: 'Bom', worn: 'Desgastado', damaged: 'Danificado', not_working: 'Sem funcionar', incomplete: 'Incompleto' },
  },
  'en': {
    termTitle: 'Term of responsibility for equipment',
    signature: 'Holder’s signature and date',
    receiptTitle: 'Equipment return receipt',
    holder: 'Holder',
    registration: 'Registration number',
    employer: 'Employer',
    date: 'Date',
    place: 'Place',
    arrangement: 'Work arrangement',
    receivedBy: 'Received by',
    reason: 'Reason',
    notes: 'Notes',
    columns: ['Item', 'Tag', 'Serial number', 'Model', 'Qty', 'Accessories', 'Condition'],
    termText: 'I confirm that I received the items below, in the condition stated, for use at work, and I undertake to take care of them and to return them when asked or when my employment ends.',
    receiptText: 'The items below were returned and received in the condition stated. This receipt is yours to keep.',
    conditions: { good: 'Good', worn: 'Worn', damaged: 'Damaged', not_working: 'Not working', incomplete: 'Incomplete' },
  },
  'es': {
    termTitle: 'Término de responsabilidad por la custodia de equipos',
    signature: 'Firma de la persona responsable y fecha',
    receiptTitle: 'Recibo de devolución de equipos',
    holder: 'Responsable',
    registration: 'Número de legajo',
    employer: 'Empleador',
    date: 'Fecha',
    place: 'Lugar',
    arrangement: 'Modalidad de trabajo',
    receivedBy: 'Recibido por',
    reason: 'Motivo',
    notes: 'Observaciones',
    columns: ['Elemento', 'Etiqueta', 'Número de serie', 'Modelo', 'Cant.', 'Accesorios', 'Estado'],
    termText: 'Declaro haber recibido los elementos siguientes, en el estado indicado, para uso en el trabajo, y me comprometo a cuidarlos y a devolverlos cuando se me pida o al terminar la relación laboral.',
    receiptText: 'Los elementos siguientes fueron devueltos y recibidos en el estado indicado. Este recibo es suyo.',
    conditions: { good: 'Bueno', worn: 'Desgastado', damaged: 'Dañado', not_working: 'Sin funcionar', incomplete: 'Incompleto' },
  },
} as const;

const ESCAPES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' };

/** HTML-escapes a value; `null` becomes an em dash. */
export function escapeHtml(value: string | number | null): string {
  if (value === null) return '—';
  return String(value).replace(/[&<>"']/g, char => ESCAPES[char] ?? char);
}

/** The language a Legal Entity's documents are written in, from its country. */
export function languageFor(country: string | null): TermLanguage {
  // This selects presentation copy, not a statutory rule. Use the locale's likely language.
  const language = country && /^[A-Z]{2}$/.test(country) ? new Intl.Locale(`und-${country}`).maximize().language : null;
  if (language === 'pt') return 'pt-BR';
  if (language === 'es') return 'es';
  return 'en';
}

function page(language: TermLanguage, title: string, body: string): string {
  return [
    '<!doctype html>',
    `<html lang="${language}"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>`,
    '<style>body{font-family:sans-serif;margin:2rem;line-height:1.5}table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:.25rem .5rem;text-align:left}dt{font-weight:bold}</style>',
    `</head><body><h1>${escapeHtml(title)}</h1>${body}</body></html>`,
  ].join('');
}

function itemsTable(language: TermLanguage, items: readonly DocumentItem[]): string {
  const copy = COPY[language];
  const head = copy.columns.map(column => `<th>${escapeHtml(column)}</th>`).join('');
  const rows = items.map(item => `<tr>${[
    item.type, item.tag, item.serialNumber, item.model, item.quantity, item.accessories, copy.conditions[item.condition],
  ].map(value => `<td>${escapeHtml(value)}</td>`).join('')}</tr>`).join('');
  return `<table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;
}

function facts(entries: readonly (readonly [string, string | null])[]): string {
  return `<dl>${entries.map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>`).join('')}</dl>`;
}

/** The Term of Responsibility of one Delivery, listing every item delivered. */
export function renderTerm(input: TermFacts): string {
  const copy = COPY[input.language];
  return page(input.language, copy.termTitle, [
    facts([
      [copy.holder, input.holderName],
      [copy.registration, input.registrationNumber],
      [copy.employer, input.legalEntityName],
      [copy.date, input.date],
      [copy.place, input.place],
      [copy.arrangement, input.arrangement],
    ]),
    `<p>${escapeHtml(copy.termText)}</p>`,
    itemsTable(input.language, input.items),
    `<p style="margin-top:4rem">________________________________________<br>${escapeHtml(copy.signature)}</p>`,
  ].join(''));
}

/** The receipt of one Return, which the person keeps. */
export function renderReceipt(input: ReceiptFacts): string {
  const copy = COPY[input.language];
  return page(input.language, copy.receiptTitle, [
    facts([
      [copy.holder, input.holderName],
      [copy.employer, input.legalEntityName],
      [copy.date, input.date],
      [copy.receivedBy, input.receivedBy],
      [copy.reason, input.reason],
      [copy.notes, input.notes],
    ]),
    `<p>${escapeHtml(copy.receiptText)}</p>`,
    itemsTable(input.language, input.items),
  ].join(''));
}
