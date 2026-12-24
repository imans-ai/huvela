/**
 * The HTML file of a Punch Receipt: a standalone page the worker can keep, built on the client from
 * the receipt view with translated labels. Pure: every value is escaped. A receipt of a Recorder
 * whose claim is not formal says so in its title and in a notice; it never reads as a statutory
 * receipt.
 */
import type { ReceiptView } from './types';

export interface ReceiptLabels {
  readonly title: string;
  readonly notice: string;
  readonly classification: string | null;
  readonly fields: {
    readonly employer: string;
    readonly worker: string;
    readonly registrationNumber: string;
    readonly date: string;
    readonly time: string;
    readonly zone: string;
    readonly recorder: string;
    readonly sequence: string;
    readonly recordedAt: string;
    readonly method: string;
    readonly hash: string;
    readonly previousHash: string;
  };
  readonly method: string;
  readonly dateText: string;
  readonly recordedAtText: string;
}

const escape = (text: string) => text
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

/** The receipt as a complete HTML document. */
export function receiptHtml(receipt: ReceiptView, labels: ReceiptLabels, lang: string): string {
  const rows: [string, string][] = [
    [labels.fields.employer, `${receipt.employer.name} (${receipt.employer.taxId})`],
    [labels.fields.worker, receipt.worker.displayName ?? '—'],
    [labels.fields.registrationNumber, receipt.worker.registrationNumber ?? '—'],
    [labels.fields.date, labels.dateText],
    [labels.fields.time, receipt.localTime],
    [labels.fields.zone, receipt.timeZone],
    [labels.fields.recorder, labels.classification ? `${receipt.recorder.name} — ${labels.classification}` : receipt.recorder.name],
    [labels.fields.sequence, String(receipt.sequence)],
    [labels.fields.recordedAt, labels.recordedAtText],
    [labels.fields.method, labels.method],
    [labels.fields.hash, receipt.hash],
    [labels.fields.previousHash, receipt.prevHash],
  ];
  const body = rows.map(([label, value]) => `<tr><th scope="row">${escape(label)}</th><td>${escape(value)}</td></tr>`).join('');
  return [
    '<!doctype html>',
    `<html lang="${escape(lang)}">`,
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escape(labels.title)}</title>`,
    '<style>body{font-family:system-ui,sans-serif;margin:24px;color:#1f2328}h1{font-size:20px;font-weight:600}'
    + 'p.notice{border:1px solid #c9ccd1;padding:12px;border-radius:6px}table{border-collapse:collapse;width:100%}'
    + 'th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #e3e5e8;vertical-align:top}td{word-break:break-all}</style>',
    '</head><body>',
    `<h1>${escape(labels.title)}</h1>`,
    `<p class="notice">${escape(labels.notice)}</p>`,
    `<table>${body}</table>`,
    '</body></html>',
  ].join('\n');
}

/** A file name for the receipt: the date, the time and the sequence. */
export function receiptFileName(receipt: ReceiptView): string {
  return `receipt-${receipt.localDate}-${receipt.localTime.replace(/:/g, '')}-${receipt.sequence}.html`;
}
