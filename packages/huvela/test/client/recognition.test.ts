/**
 * The recognition screens' pure client logic: a Company Value's name in the reader's locale, "a
 * colleague" for someone hidden by a Visibility Restriction, the Monday-to-Sunday week the wall
 * asks Celebrations for, a birthday without its year, what a viewer may do with a card, and
 * appending wall pages without repeating a card.
 */
import { describe, expect, it } from 'vitest';
import { appendCards, cardActions, dayAndMonth, labelIn, namesOf, valueName, weekAround } from '../../app/areas/recognition/labels';
import type { RecognitionCard } from '../../app/areas/recognition/types';

const t = (key: string) => `[${key}]`;
const card = (overrides: Partial<RecognitionCard>) => ({ id: 'a', role: 'colleague', myPart: null, ...overrides }) as RecognitionCard;

describe('the recognition screens', () => {
  it('name a Company Value in the reader’s locale, then its language, then any, then its key or code', () => {
    const labels = { 'pt-br': 'Fazer juntos', 'en': 'Do it together' };
    expect(labelIn(labels, 'en')).toBe('Do it together');
    expect(labelIn(labels, 'pt-BR')).toBe('Fazer juntos');
    expect(labelIn(labels, 'pt-pt')).toBe('Fazer juntos');
    expect(labelIn(labels, 'es')).toBe('Fazer juntos');
    expect(valueName({ code: 'x', labels: {}, labelKey: 'huvela.key' }, 'en', t)).toBe('[huvela.key]');
    expect(valueName({ code: 'x', labels: {}, labelKey: null }, 'en', t)).toBe('x');
  });

  it('name a restricted person as a colleague, in a list of the reader’s language', () => {
    const people = [
      { personId: '1', name: 'Ana', initials: 'A', restricted: false },
      { personId: '2', name: null, initials: '', restricted: true },
      { personId: '3', name: 'Caio', initials: 'C', restricted: false },
    ];
    expect(namesOf(people, t, 'en')).toBe('Ana, [huvela.recognition.card.colleague], and Caio');
    expect(namesOf(people.slice(0, 1), t, 'pt-BR')).toBe('Ana');
  });

  it('ask for the week from Monday to Sunday, and show a day without the year', () => {
    expect(weekAround(new Date(2026, 10, 14))).toEqual({ from: '2026-11-09', to: '2026-11-15' });
    expect(weekAround(new Date(2026, 10, 16))).toEqual({ from: '2026-11-16', to: '2026-11-22' });
    expect(dayAndMonth('2026-11-18', 'en-US')).toBe('Wednesday, November 18');
    expect(dayAndMonth('2026-11-18', 'pt-BR')).not.toContain('2026');
  });

  it('offer the answer and hiding to a recipient, withdrawing to the author, reporting to anyone else', () => {
    expect(cardActions(card({ role: 'recipient', myPart: 'pending' }))).toEqual({ answer: true, hide: true, withdraw: false, report: true });
    expect(cardActions(card({ role: 'recipient', myPart: 'allowed' }))).toMatchObject({ answer: false, hide: true });
    expect(cardActions(card({ role: 'author' }))).toEqual({ answer: false, hide: false, withdraw: true, report: false });
    expect(cardActions(card({ role: 'colleague' }))).toEqual({ answer: false, hide: false, withdraw: false, report: true });
  });

  it('append a later page, dropping cards already shown', () => {
    expect(appendCards([card({ id: 'a' }), card({ id: 'b' })], [card({ id: 'b' }), card({ id: 'c' })]).map(item => item.id)).toEqual(['a', 'b', 'c']);
  });
});
