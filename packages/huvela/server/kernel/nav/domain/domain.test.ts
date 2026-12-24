import { describe, expect, it } from 'vitest';
import { foldSearchText } from './fold';
import { capped, checkSourceKey, mergeForYou, problemOfDue, problemOfKind, problemOfLink } from './sources';

describe('foldSearchText', () => {
  it('lowers case, strips diacritics and collapses white space', () => {
    expect(foldSearchText('  Férias   da  AÇÃO\tJosé ')).toBe('ferias da acao jose');
  });

  it('is the identity on folded text', () => {
    expect(foldSearchText(foldSearchText('Licença-Maternidade'))).toBe('licenca-maternidade');
  });
});

describe('what a source may answer', () => {
  it('accepts links under /huvela only', () => {
    expect(problemOfLink({ title: 'Vacation', href: '/huvela/me/time-off?x=1' })).toBeNull();
    expect(problemOfLink({ title: 'Home', href: '/huvela' })).toBeNull();
    expect(problemOfLink({ title: 'Elsewhere', href: 'https://example.test/huvela' })).not.toBeNull();
    expect(problemOfLink({ title: 'Protocol-relative', href: '//example.test' })).not.toBeNull();
    expect(problemOfLink({ title: 'Sibling', href: '/huvelax' })).not.toBeNull();
    expect(problemOfLink({ title: '  ', href: '/huvela' })).not.toBeNull();
  });

  it('checks kinds, dates and keys', () => {
    expect(problemOfKind('article')).toBeNull();
    expect(problemOfKind('Article')).not.toBeNull();
    expect(problemOfDue(undefined)).toBeNull();
    expect(problemOfDue('2026-11-14')).toBeNull();
    expect(problemOfDue('14/11/2026')).not.toBeNull();
    expect(() => checkSourceKey('Search source', 'services.articles')).not.toThrow();
    expect(() => checkSourceKey('Search source', 'articles')).toThrow(/<module>\.<snake_case>/);
  });
});

describe('capped', () => {
  it('cuts and says whether there was more', () => {
    expect(capped([1, 2, 3], 2)).toEqual({ shown: [1, 2], more: true });
    expect(capped([1, 2], 2)).toEqual({ shown: [1, 2], more: false });
  });
});

describe('mergeForYou', () => {
  const item = (title: string, due?: string) => (due === undefined ? { title } : { title, due });

  it('puts dated items first, earliest first, then undated ones in the sources\' order', () => {
    const merged = mergeForYou([
      { position: 0, items: [item('a-undated'), item('a-late', '2026-12-01')] },
      { position: 1, items: [item('b-early', '2026-11-20'), item('b-undated')] },
    ], 3, 10);
    expect(merged.map(i => i.title)).toEqual(['b-early', 'a-late', 'a-undated', 'b-undated']);
  });

  it('reads only perSource items of a source and cuts the list at the cap', () => {
    const many = ['1', '2', '3', '4', '5'].map(n => item(`a${n}`));
    expect(mergeForYou([{ position: 0, items: many }], 3, 10).map(i => i.title)).toEqual(['a1', 'a2', 'a3']);
    expect(mergeForYou([{ position: 0, items: many }, { position: 1, items: many.map(i => item(i.title.replace('a', 'b'))) }], 3, 4).map(i => i.title))
      .toEqual(['a1', 'a2', 'a3', 'b1']);
  });

  it('keeps ties on the same day in the sources\' order', () => {
    const merged = mergeForYou([
      { position: 1, items: [item('second', '2026-11-20')] },
      { position: 0, items: [item('first', '2026-11-20')] },
    ], 3, 10);
    expect(merged.map(i => i.title)).toEqual(['first', 'second']);
  });
});
