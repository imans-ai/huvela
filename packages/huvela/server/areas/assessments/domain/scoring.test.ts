import { describe, expect, it } from 'vitest';
import { factorScores, keyed, positionOnLine, thirdOf } from './scoring';

const EXTRAVERSION = {
  code: 'extraversion',
  items: [
    { item: 'e1', reverse: false },
    { item: 'e2', reverse: true },
    { item: 'e3', reverse: false },
  ],
};

describe('factor scoring', () => {
  it('reads a reverse-keyed item from the other end of the scale', () => {
    expect(keyed(1, true)).toBe(5);
    expect(keyed(4, true)).toBe(2);
    expect(keyed(4, false)).toBe(4);
  });

  it('scores a factor as the mean of its keyed items, to one decimal', () => {
    // 5, 6 − 2 = 4, 4: 13 / 3 = 4.333… → 4.3
    expect(factorScores([EXTRAVERSION], { e1: 5, e2: 2, e3: 4 })).toEqual([{ factor: 'extraversion', score: 4.3 }]);
    // 2, 6 − 1 = 5, 3: 10 / 3 = 3.333… → 3.3
    expect(factorScores([EXTRAVERSION], { e1: 2, e2: 1, e3: 3 })).toEqual([{ factor: 'extraversion', score: 3.3 }]);
  });

  it('rounds a half up', () => {
    const two = { code: 'pair', items: [{ item: 'a', reverse: false }, { item: 'b', reverse: false }] };
    expect(factorScores([two], { a: 3, b: 4 })).toEqual([{ factor: 'pair', score: 3.5 }]);
    const four = { code: 'four', items: ['a', 'b', 'c', 'd'].map(item => ({ item, reverse: false })) };
    // 15 / 4 = 3.75 → 3.8
    expect(factorScores([four], { a: 3, b: 4, c: 4, d: 4 })).toEqual([{ factor: 'four', score: 3.8 }]);
  });

  it('gives no score to a factor with an item unanswered or off the scale, and scores the others', () => {
    const other = { code: 'other', items: [{ item: 'o1', reverse: false }] };
    expect(factorScores([EXTRAVERSION, other], { e1: 5, e3: 4, o1: 2 })).toEqual([
      { factor: 'extraversion', score: null },
      { factor: 'other', score: 2 },
    ]);
    expect(factorScores([EXTRAVERSION], { e1: 5, e2: 6, e3: 4 })).toEqual([{ factor: 'extraversion', score: null }]);
    expect(factorScores([EXTRAVERSION], { e1: 5, e2: 2.5, e3: 4 })).toEqual([{ factor: 'extraversion', score: null }]);
    expect(factorScores([{ code: 'empty', items: [] }], {})).toEqual([{ factor: 'empty', score: null }]);
  });

  it('places a score on the line and in one of three equal parts', () => {
    expect(positionOnLine(1)).toBe(0);
    expect(positionOnLine(3)).toBe(0.5);
    expect(positionOnLine(5)).toBe(1);
    expect(thirdOf(2.3)).toBe(0);
    expect(thirdOf(2.4)).toBe(1);
    expect(thirdOf(3.6)).toBe(1);
    expect(thirdOf(3.7)).toBe(2);
    expect(thirdOf(5)).toBe(2);
  });
});
