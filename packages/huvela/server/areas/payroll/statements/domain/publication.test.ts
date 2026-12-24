import { describe, expect, it } from 'vitest';
import { publicationOf, visibleToPerson } from './publication';

describe('the publication fact', () => {
  it('is complete only when every current statement is published', () => {
    expect(publicationOf(['published', 'published', 'superseded'], 'partial')).toBe('complete');
    expect(publicationOf(['published', 'withheld'], 'not_started')).toBe('partial');
    expect(publicationOf(['ready', 'ready'], 'not_started')).toBe('not_started');
    expect(publicationOf([], 'not_started')).toBe('not_started');
  });

  it('keeps a waiver until everything is published', () => {
    expect(publicationOf(['published', 'withheld'], 'waived')).toBe('waived');
    expect(publicationOf(['published'], 'waived')).toBe('complete');
  });
});

describe('what the Person sees', () => {
  it('never shows a statement before it was published', () => {
    expect(visibleToPerson({ state: 'ready', documentVersionId: null })).toBe(false);
    expect(visibleToPerson({ state: 'withheld', documentVersionId: null })).toBe(false);
    expect(visibleToPerson({ state: 'superseded', documentVersionId: null })).toBe(false);
    expect(visibleToPerson({ state: 'published', documentVersionId: 'v1' })).toBe(true);
    expect(visibleToPerson({ state: 'superseded', documentVersionId: 'v1' })).toBe(true);
  });
});
