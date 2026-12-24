import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import { renderReceipt, renderTerm } from './documents';
import { canDeliver, canReserve, canRetire, overdueDays, pastGrace, stateOnReport, stateOnResolve, stateOnReturn } from './model';

const day = (text: string) => LocalDate.parse(text);

describe('the holder rule over an Asset state', () => {
  it('reserves and delivers only what is on the shelf, or reserved for the same line', () => {
    expect(canReserve('available')).toBe(true);
    expect(canReserve('reserved')).toBe(false);
    expect(canDeliver('available', false)).toBe(true);
    expect(canDeliver('reserved', true)).toBe(true);
    expect(canDeliver('reserved', false)).toBe(false);
    expect(canDeliver('in_custody', true)).toBe(false);
    expect(canDeliver('in_repair', false)).toBe(false);
  });

  it('never retires what someone holds', () => {
    expect(canRetire('in_custody')).toBe(false);
    expect(canRetire('retired')).toBe(false);
    expect(canRetire('missing')).toBe(true);
  });

  it('moves the Asset as occurrences are reported and resolved, and as it comes back', () => {
    expect(stateOnReport('loss')).toBe('missing');
    expect(stateOnReport('theft')).toBe('missing');
    expect(stateOnReport('damage')).toBeNull();
    expect(stateOnResolve('repair', true)).toBe('in_repair');
    expect(stateOnResolve('write_off', false)).toBe('retired');
    expect(stateOnResolve('recovered', true)).toBe('in_custody');
    expect(stateOnResolve('recovered', false)).toBe('available');
    expect(stateOnResolve('no_action', true)).toBeNull();
    expect(stateOnReturn('good')).toBe('available');
    expect(stateOnReturn('worn')).toBe('available');
    expect(stateOnReturn('damaged')).toBe('in_repair');
    expect(stateOnReturn('not_working')).toBe('in_repair');
  });
});

describe('overdue returns', () => {
  it('is late from the day after the expected return, and never without one', () => {
    expect(overdueDays(null, day('2026-11-14'))).toBeNull();
    expect(overdueDays(day('2026-11-14'), day('2026-11-14'))).toBeNull();
    expect(overdueDays(day('2026-11-13'), day('2026-11-14'))).toBe(1);
    expect(overdueDays(day('2026-10-30'), day('2026-11-14'))).toBe(15);
  });

  it('passes the grace period only after its last day', () => {
    expect(pastGrace(day('2026-11-04'), day('2026-11-14'), 10)).toBe(false);
    expect(pastGrace(day('2026-11-03'), day('2026-11-14'), 10)).toBe(true);
    expect(pastGrace(null, day('2026-11-14'), 0)).toBe(false);
  });
});

describe('the term and the receipt', () => {
  const item = { type: 'Notebook', tag: 'NB-0001', serialNumber: '<script>', model: null, quantity: 1, accessories: 'Carregador', condition: 'good' as const };

  it('lists every item of the Delivery, escaped, in the Legal Entity language, and says nothing about charges', () => {
    const html = renderTerm({
      language: 'pt-BR', holderName: 'Lucas Ferraz', registrationNumber: '000123', legalEntityName: 'Taruvel & Cia', date: day('2026-11-14'),
      place: 'Recepção', arrangement: 'hybrid', items: [item],
    });
    expect(html).toContain('<html lang="pt-BR">');
    expect(html).toContain('Termo de responsabilidade');
    expect(html).toContain('NB-0001');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('Taruvel &amp; Cia');
    expect(html).not.toContain('<script>');
    expect(html.toLowerCase()).not.toMatch(/descont|deduc|cobran/);
  });

  it('gives the person a receipt of what came back', () => {
    const html = renderReceipt({
      language: 'en', holderName: 'Joana Martins', legalEntityName: 'Taruvel Europa', date: day('2026-11-14'), receivedBy: 'Bruno', reason: 'returned',
      items: [{ ...item, condition: 'worn' }], notes: null,
    });
    expect(html).toContain('Equipment return receipt');
    expect(html).toContain('Worn');
    expect(html).toContain('This receipt is yours to keep.');
  });
});
