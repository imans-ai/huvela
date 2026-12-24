/**
 * The pure parts of the `timeclock` client: the clock of the punch page, the receipt file and its
 * labels, and the registry of sections other areas add to the punch page. Screens have no component
 * tests (`app/kernel/screens/README.md`).
 */
import { describe, expect, it } from 'vitest';
import { hoursMinutes, localDateLabel, newTapKey, offsetLabel, serverNowMs, serverOffset, wallClock } from '../../app/areas/timeclock/journal/clock';
import { receiptFileName, receiptHtml } from '../../app/areas/timeclock/journal/receipt-html';
import { receiptLabels, receiptNotice, receiptTitle } from '../../app/areas/timeclock/journal/receipt-labels';
import { myTimeSections, registerMyTimeSection } from '../../app/areas/timeclock/journal/sections';
import type { ReceiptView } from '../../app/areas/timeclock/journal/types';

const receipt: ReceiptView = {
  journalId: 'j-1',
  relationshipId: 'r-1',
  recorder: {
    id: 'rec-1',
    name: 'Sede <Centro>',
    kind: 'builtin',
    classification: { code: 'managerial', labelKey: 'label.managerial', formal: false, receiptNoticeKey: 'notice.managerial' },
    legalEntityName: 'Alfa Ltda.',
  },
  sequence: 12,
  hash: 'a'.repeat(64),
  prevHash: 'b'.repeat(64),
  punchedAt: '2026-11-14T11:00:00.000Z',
  recordedAt: '2026-11-14T11:00:02.000Z',
  localDate: '2026-11-14',
  localTime: '08:00:00',
  timeZone: 'America/Sao_Paulo',
  offsetSeconds: -10800,
  collector: 'web',
  transport: 'direct',
  online: true,
  declaredDirection: null,
  annotations: [],
  hasEvidence: false,
  worker: { displayName: 'Marta "M." Prado', registrationNumber: '000012' },
  employer: { name: 'Alfa & Filhos Ltda.', taxId: '00.000.000/0001-00' },
  draft: true,
};

const t = (key: string) => `«${key}»`;

describe('the punch page\'s clock', () => {
  it('measures the device against the server and reads the server\'s now from it', () => {
    const offset = serverOffset('2026-11-14T12:00:00.000Z', Date.parse('2026-11-14T12:00:07.000Z'));
    expect(offset).toBe(-7000);
    expect(serverNowMs(offset, Date.parse('2026-11-14T12:01:07.000Z'))).toBe(Date.parse('2026-11-14T12:01:00.000Z'));
  });

  it('shows the wall clock of the legal zone, not the device\'s', () => {
    expect(wallClock(Date.parse('2026-11-14T12:00:09.000Z'), 'America/Sao_Paulo', 'pt-BR')).toBe('09:00:09');
    expect(wallClock(Date.parse('2026-11-14T12:00:09.000Z'), 'Europe/Lisbon', 'en')).toBe('12:00:09');
  });

  it('labels a local date without converting zones, and an offset', () => {
    expect(localDateLabel('2026-11-14', 'en')).toContain('14');
    expect(localDateLabel('not a date', 'en')).toBe('not a date');
    expect(hoursMinutes('08:01:23')).toBe('08:01');
    expect(offsetLabel(-10800)).toBe('UTC−03:00');
    expect(offsetLabel(19800)).toBe('UTC+05:30');
  });

  it('gives each tap its own key, and a retry the same one', () => {
    let counter = 0;
    const next = () => `uuid-${++counter}`;
    const first = newTapKey(next);
    const second = newTapKey(next);
    expect(first).toBe('punch-uuid-1');
    expect(second).not.toBe(first);
    expect(newTapKey().length).toBeGreaterThanOrEqual(8);
  });
});

describe('the receipt', () => {
  it('is a confirmation, with the statement of its Recorder, unless the claim is formal', () => {
    expect(receiptTitle(t, receipt)).toBe('«huvela.timeclock.journal.receipt.title_confirmation»');
    expect(receiptNotice(t, receipt)).toBe('«notice.managerial»');
    const formal = { ...receipt, draft: false };
    expect(receiptTitle(t, formal)).toBe('«huvela.timeclock.journal.receipt.title_receipt»');
    expect(receiptNotice(t, { ...receipt, recorder: { ...receipt.recorder, classification: null } })).toBe('«huvela.timeclock.journal.receipt.records_only»');
  });

  it('is a standalone HTML file with every value escaped and the not-a-receipt notice in it', () => {
    const html = receiptHtml(receipt, receiptLabels(t, 'en', receipt), 'en');
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('Alfa &amp; Filhos Ltda. (00.000.000/0001-00)');
    expect(html).toContain('Marta &quot;M.&quot; Prado');
    expect(html).toContain('Sede &lt;Centro&gt; — «label.managerial»');
    expect(html).toContain('«notice.managerial»');
    expect(html).toContain('<td>08:00:00</td>');
    expect(html).toContain('a'.repeat(64));
    expect(html).not.toContain('<Centro>');
  });

  it('is named by its date, time and sequence', () => {
    expect(receiptFileName(receipt)).toBe('receipt-2026-11-14-080000-12.html');
  });
});

describe('the sections other areas add to the punch page', () => {
  it('are kept in order, replaced by id, and those without an order come last', () => {
    const component = {};
    registerMyTimeSection({ id: 'results.today', order: 10, component });
    registerMyTimeSection({ id: 'results.attention', order: 110, component });
    registerMyTimeSection({ id: 'results.loose', component });
    registerMyTimeSection({ id: 'results.today', order: 20, component });
    const ids = myTimeSections().map(section => section.id);
    expect(ids.indexOf('results.today')).toBeLessThan(ids.indexOf('results.attention'));
    expect(ids.at(-1)).toBe('results.loose');
    expect(ids.filter(id => id === 'results.today')).toHaveLength(1);
  });
});
