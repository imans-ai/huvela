import { describe, expect, it } from 'vitest';
import type { Id } from '../../../kernel/ids';
import { type ProfileRowSet, type Scope, type ScopeFacts, resolveExpectations, rowSetIssue, scopeKey, scopeMatches, scopeShapeIssue } from './profile';

const id = (value: string) => value as Id;
const scope = (kind: Scope['kind'], refId: string | null = null, secondRefId: string | null = null): Scope => ({
  kind,
  refId: refId === null ? null : id(refId),
  secondRefId: secondRefId === null ? null : id(secondRefId),
});

function set(profileId: string, of: Scope, rows: Readonly<Record<string, number>>): ProfileRowSet {
  return {
    profileId: id(profileId),
    scope: of,
    rowId: id(`${profileId}-row`),
    validFrom: '2024-01-01',
    rows: Object.entries(rows).map(([competencyId, expectedLevel]) => ({ competencyId: id(competencyId), expectedLevel })),
  };
}

const developer: ScopeFacts = { jobId: id('job-dev'), familyId: id('family-tech'), levelId: id('level-p2'), leads: false };

describe('which scopes match a relationship', () => {
  it('matches the organisation always, leadership only for someone who leads, and each reference exactly', () => {
    expect(scopeMatches(scope('organization'), developer)).toBe(true);
    expect(scopeMatches(scope('leadership'), developer)).toBe(false);
    expect(scopeMatches(scope('leadership'), { ...developer, leads: true })).toBe(true);
    expect(scopeMatches(scope('job', 'job-dev'), developer)).toBe(true);
    expect(scopeMatches(scope('job', 'job-qa'), developer)).toBe(false);
    expect(scopeMatches(scope('job_family', 'family-tech'), developer)).toBe(true);
    expect(scopeMatches(scope('job_level', 'level-p2'), developer)).toBe(true);
    expect(scopeMatches(scope('family_level', 'family-tech', 'level-p2'), developer)).toBe(true);
    expect(scopeMatches(scope('family_level', 'family-tech', 'level-p1'), developer)).toBe(false);
  });

  it('matches no family or level scope for a Job without them, nor any Job scope without a Job', () => {
    const none: ScopeFacts = { jobId: null, familyId: null, levelId: null, leads: false };
    expect(scopeMatches(scope('job_family', 'family-tech'), none)).toBe(false);
    expect(scopeMatches(scope('job_level', 'level-p2'), none)).toBe(false);
    expect(scopeMatches(scope('job', 'job-dev'), none)).toBe(false);
  });
});

describe('profile resolution', () => {
  it('joins the competencies of every matching scope and takes each level from the most specific', () => {
    const resolved = resolveExpectations([
      set('org', scope('organization'), { communication: 3, teamwork: 3 }),
      set('lead', scope('leadership'), { communication: 4, people: 3 }),
      set('family', scope('job_family', 'family-tech'), { coding: 2 }),
      set('level', scope('job_level', 'level-p2'), { coding: 3, problems: 3 }),
      set('family-level', scope('family_level', 'family-tech', 'level-p2'), { problems: 4 }),
      set('job', scope('job', 'job-dev'), { teamwork: 4 }),
      set('other-job', scope('job', 'job-qa'), { quality: 4 }),
    ], { ...developer, leads: true });

    const levels = Object.fromEntries(resolved.map(entry => [entry.competencyId, [entry.expectedLevel, entry.source.scope.kind]]));
    expect(levels).toEqual({
      communication: [4, 'leadership'],
      teamwork: [4, 'job'],
      people: [3, 'leadership'],
      coding: [3, 'job_level'],
      problems: [4, 'family_level'],
    });
  });

  it('says which less specific scopes each level overrode, the most specific first', () => {
    const [entry] = resolveExpectations([
      set('org', scope('organization'), { teamwork: 2 }),
      set('family', scope('job_family', 'family-tech'), { teamwork: 3 }),
      set('job', scope('job', 'job-dev'), { teamwork: 4 }),
    ], developer);
    expect(entry?.source).toMatchObject({ profileId: 'job', expectedLevel: 4 });
    expect(entry?.overridden.map(source => [source.profileId, source.expectedLevel])).toEqual([['family', 3], ['org', 2]]);
  });

  it('resolves nothing when no scope matches', () => {
    expect(resolveExpectations([set('job', scope('job', 'job-qa'), { quality: 4 })], developer)).toEqual([]);
  });
});

describe('the shape of a scope and of its rows', () => {
  it('asks each kind for exactly the references it takes', () => {
    expect(scopeShapeIssue(scope('organization'))).toBeNull();
    expect(scopeShapeIssue(scope('leadership', 'x'))).toBe('ref_not_allowed');
    expect(scopeShapeIssue(scope('job'))).toBe('ref_required');
    expect(scopeShapeIssue(scope('job_family', 'f', 'l'))).toBe('second_ref_not_allowed');
    expect(scopeShapeIssue(scope('family_level', 'f'))).toBe('second_ref_required');
    expect(scopeShapeIssue(scope('family_level', 'f', 'l'))).toBeNull();
  });

  it('keys one profile per scope', () => {
    expect(scopeKey(scope('organization'))).toBe('organization::');
    expect(scopeKey(scope('family_level', 'f', 'l'))).toBe('family_level:f:l');
  });

  it('refuses a competency named twice and a level below one', () => {
    expect(rowSetIssue([{ competencyId: 'a', expectedLevel: 2 }, { competencyId: 'a', expectedLevel: 3 }])).toEqual({ issue: 'duplicate_competency', index: 1 });
    expect(rowSetIssue([{ competencyId: 'a', expectedLevel: 0 }])).toEqual({ issue: 'level_invalid', index: 0 });
    expect(rowSetIssue([{ competencyId: 'a', expectedLevel: 2 }])).toBeNull();
  });
});
