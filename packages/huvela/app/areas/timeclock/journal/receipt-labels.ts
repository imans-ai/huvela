/**
 * The translated labels of a receipt, shared by the receipt card and the downloaded file. Takes the
 * page's `t` and locale so that it stays a plain function.
 */
import { localDateLabel } from './clock';
import type { ReceiptLabels } from './receipt-html';
import type { ReceiptView } from './types';

type Translate = (key: string, params?: Record<string, unknown>) => string;

const KEY = 'huvela.timeclock.journal.receipt';

/** The title: a confirmation, not a receipt, unless the Recorder's claim is formal. */
export function receiptTitle(t: Translate, receipt: ReceiptView): string {
  return t(receipt.draft ? `${KEY}.title_confirmation` : `${KEY}.title_receipt`);
}

/** The statement a receipt carries about its Recorder. */
export function receiptNotice(t: Translate, receipt: ReceiptView): string {
  const classification = receipt.recorder.classification;
  return t(classification ? classification.receiptNoticeKey : `${KEY}.records_only`);
}

export function receiptLabels(t: Translate, locale: string, receipt: ReceiptView): ReceiptLabels {
  return {
    title: receiptTitle(t, receipt),
    notice: receiptNotice(t, receipt),
    classification: receipt.recorder.classification ? t(receipt.recorder.classification.labelKey) : null,
    fields: {
      employer: t(`${KEY}.fields.employer`),
      worker: t(`${KEY}.fields.worker`),
      registrationNumber: t(`${KEY}.fields.registration_number`),
      date: t(`${KEY}.fields.date`),
      time: t(`${KEY}.fields.time`),
      zone: t(`${KEY}.fields.zone`),
      recorder: t(`${KEY}.fields.recorder`),
      sequence: t(`${KEY}.fields.sequence`),
      recordedAt: t(`${KEY}.fields.recorded_at`),
      method: t(`${KEY}.fields.method`),
      hash: t(`${KEY}.fields.hash`),
      previousHash: t(`${KEY}.fields.previous_hash`),
    },
    method: receipt.collector ? t(`huvela.timeclock.journal.collectors.${receipt.collector}`) : '—',
    dateText: localDateLabel(receipt.localDate, locale),
    recordedAtText: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'medium', timeZone: receipt.timeZone }).format(new Date(receipt.recordedAt)),
  };
}
