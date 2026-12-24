import { describe, expect, it } from 'vitest';
import { type PersonNames, cleanName, derivedNames, displayName, everydayFrom, foldText, initialsFrom } from './names';

const plain: PersonNames = { legalName: 'Helena Vasconcelos Prado' };
const withParts: PersonNames = { legalName: 'Helena Maria Vasconcelos Prado', givenNames: 'Helena Maria', familyNames: 'Vasconcelos Prado' };
const social: PersonNames = { legalName: 'Rafael Moreira Lins', givenNames: 'Rafael', familyNames: 'Moreira Lins', socialName: 'Rafaela Moreira Lins' };
const socialWithParts: PersonNames = { ...social, socialGivenNames: 'Rafaela', socialFamilyNames: 'Moreira Lins' };
const preferred: PersonNames = { ...withParts, preferredName: 'Lena' };
const socialAndPreferred: PersonNames = { ...social, preferredName: 'Rafa' };

describe('displayName', () => {
  it.each([
    // [case, person, everyday, formal, legal, sort, initials]
    ['no parts, no social name', plain, 'Helena Prado', 'Helena Vasconcelos Prado', 'Helena Vasconcelos Prado', 'Helena Vasconcelos Prado', 'HP'],
    ['parts, no social name', withParts, 'Helena Prado', 'Helena Maria Vasconcelos Prado', 'Helena Maria Vasconcelos Prado', 'Vasconcelos Prado, Helena Maria', 'HP'],
    ['a social name without its parts', social, 'Rafaela Moreira Lins', 'Rafaela Moreira Lins', 'Rafael Moreira Lins', 'Rafaela Moreira Lins', 'RL'],
    ['a social name with its parts', socialWithParts, 'Rafaela Moreira Lins', 'Rafaela Moreira Lins', 'Rafael Moreira Lins', 'Moreira Lins, Rafaela', 'RL'],
    ['a preferred name', preferred, 'Lena', 'Helena Maria Vasconcelos Prado', 'Helena Maria Vasconcelos Prado', 'Vasconcelos Prado, Helena Maria', 'L'],
    ['a preferred and a social name', socialAndPreferred, 'Rafa', 'Rafaela Moreira Lins', 'Rafael Moreira Lins', 'Rafaela Moreira Lins', 'R'],
  ] as const)('%s', (_case, person, everyday, formal, legal, sort, initials) => {
    expect(displayName(person, 'everyday')).toBe(everyday);
    expect(displayName(person, 'formal')).toBe(formal);
    expect(displayName(person, 'legal')).toBe(legal);
    expect(displayName(person, 'sort')).toBe(sort);
    expect(displayName(person, 'initials')).toBe(initials);
  });

  it('never shows the civil name for any purpose but legal when a social name exists', () => {
    for (const purpose of ['everyday', 'formal', 'sort', 'initials'] as const) {
      expect(displayName(socialWithParts, purpose)).not.toContain('Rafael ');
    }
  });

  it('uses the pack\'s legal rendering when there is one', () => {
    expect(displayName({ ...social, legalRendering: 'RAFAEL MOREIRA LINS' }, 'legal')).toBe('RAFAEL MOREIRA LINS');
  });

  it('keeps a one-word name whole and handles extra spaces', () => {
    expect(displayName({ legalName: '  Madonna ' }, 'everyday')).toBe('Madonna');
    expect(displayName({ legalName: 'Ana   Lúcia  Souza' }, 'everyday')).toBe('Ana Souza');
    expect(displayName({ legalName: 'Ana Souza', givenNames: ' ', familyNames: 'Souza' }, 'sort')).toBe('Ana Souza');
    expect(displayName({ legalName: 'Élio Ósis' }, 'initials')).toBe('ÉÓ');
  });
});

describe('derived names', () => {
  it('builds the stored names and search words from the formal and everyday names only', () => {
    expect(derivedNames(socialWithParts)).toEqual({
      shortName: 'Rafaela Moreira Lins',
      formalName: 'Rafaela Moreira Lins',
      sortName: 'Moreira Lins, Rafaela',
      searchText: 'rafaela moreira lins',
    });
    expect(derivedNames({ legalName: 'Patrícia Nogueira Abreu' }).searchText).toBe('patricia nogueira abreu');
  });

  it('gives the everyday name and initials from stored names and a preferred name', () => {
    expect(everydayFrom({ shortName: 'Helena Prado' }, null)).toBe('Helena Prado');
    expect(everydayFrom({ shortName: 'Helena Prado' }, ' Lena ')).toBe('Lena');
    expect(initialsFrom('Helena Prado')).toBe('HP');
  });

  it('folds text for matching', () => {
    expect(foldText('  João  da SILVA-Ávila ')).toBe('joao da silva avila');
    expect(cleanName('   ')).toBeNull();
  });
});
