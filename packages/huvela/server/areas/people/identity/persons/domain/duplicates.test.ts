import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../../kernel/time';
import { type MatchSubject, duplicateCandidates, nameSimilarity } from './duplicates';

const day = (text: string) => LocalDate.parse(text);
const subject = (input: Partial<MatchSubject> & { personId: string }): MatchSubject => ({
  everydayName: input.personId,
  formalName: null,
  birthDate: null,
  emails: [],
  phones: [],
  ...input,
});

const kelly = subject({
  personId: 'kelly',
  everydayName: 'Kelly Batalha',
  formalName: 'Kelly Cristina Batalha',
  birthDate: day('1996-04-21'),
  emails: ['kelly.batalha@mail.example'],
  phones: ['+55 00 90000-0042'],
});

describe('name similarity', () => {
  it('sees through accents, order, a spelling variant and a missing middle name', () => {
    expect(nameSimilarity('Kelly Cristina Batalha', 'Kelly Christina Batalha')).toBeGreaterThan(0.9);
    expect(nameSimilarity('Batalha, Kelly', 'Kelly Batalha')).toBe(1);
    expect(nameSimilarity('José Ávila', 'Jose Avila')).toBe(1);
    expect(nameSimilarity('Kelly Batalha', 'Kelly Cristina Batalha')).toBeGreaterThan(0.85);
    expect(nameSimilarity('Helena Prado', 'Marcos Quintela')).toBeLessThan(0.5);
  });
});

describe('duplicate candidates', () => {
  it('proposes a similar name with the same birth date', () => {
    const [found] = duplicateCandidates(
      { formalName: 'Kelly Christina Batalha', birthDate: day('1996-04-21'), emails: [], phones: [] },
      [kelly, subject({ personId: 'other', formalName: 'Kelly Christina Batalha', birthDate: day('1990-01-01') })],
    );
    expect(found).toMatchObject({ personId: 'kelly', reasons: ['name_and_birth_date'] });
    expect(found!.score).toBeGreaterThan(0.9);
  });

  it('proposes an e-mail or a phone match whatever the name', () => {
    const found = duplicateCandidates({ formalName: 'Someone Else', birthDate: null, emails: [' Kelly.Batalha@mail.example'], phones: ['(00) 90000-0042'] }, [kelly]);
    expect(found).toEqual([{ personId: 'kelly', everydayName: 'Kelly Batalha', birthDate: day('1996-04-21'), reasons: ['email', 'phone'], score: 0.95 }]);
  });

  it('returns only the comparison fields, never the matched e-mail or phone', () => {
    const [found] = duplicateCandidates({ formalName: null, birthDate: null, emails: ['kelly.batalha@mail.example'], phones: [] }, [kelly]);
    expect(Object.keys(found!).sort()).toEqual(['birthDate', 'everydayName', 'personId', 'reasons', 'score']);
    expect(JSON.stringify(found)).not.toContain('mail.example');
  });

  it('never proposes the probe\'s own Person, nor a name match without the same birth date', () => {
    expect(duplicateCandidates({ personId: 'kelly', formalName: kelly.formalName, birthDate: kelly.birthDate, emails: kelly.emails, phones: [] }, [kelly])).toEqual([]);
    expect(duplicateCandidates({ formalName: 'Kelly Cristina Batalha', birthDate: null, emails: [], phones: [] }, [kelly])).toEqual([]);
  });

  it('orders the proposals best first', () => {
    const second = subject({ personId: 'second', everydayName: 'K. Batalha', formalName: 'Kely Batalha', birthDate: day('1996-04-21') });
    const found = duplicateCandidates({ formalName: 'Kelly Cristina Batalha', birthDate: day('1996-04-21'), emails: ['kelly.batalha@mail.example'], phones: [] }, [second, kelly]);
    expect(found.map(item => item.personId)).toEqual(['kelly', 'second']);
  });
});
