import { describe, expect, it } from 'vitest';
import { type ArchitectureLevelFacts, type CatalogueJob, familyParentProblem, ladderDrafts, rankHolder, typicalNextJobs } from './architecture';

describe('the two-tier family rule', () => {
  const families = [
    { id: 'operations', parentId: null },
    { id: 'production', parentId: 'operations' },
    { id: 'technology', parentId: null },
  ];

  it('lets a family join a group that has no group of its own, or stand alone', () => {
    expect(familyParentProblem(families, { id: 'quality', parentId: 'operations' })).toBeNull();
    expect(familyParentProblem(families, { id: 'technology', parentId: 'operations' })).toBeNull();
    expect(familyParentProblem(families, { id: 'production', parentId: null })).toBeNull();
  });

  it('refuses a third tier, from below and from above', () => {
    expect(familyParentProblem(families, { id: 'assembly', parentId: 'production' })).toBe('job_family_two_tiers');
    expect(familyParentProblem(families, { id: 'operations', parentId: 'technology' })).toBe('job_family_two_tiers');
  });

  it('refuses a family as its own group, a loop of two and an unknown group', () => {
    expect(familyParentProblem(families, { id: 'technology', parentId: 'technology' })).toBe('job_family_cycle');
    expect(familyParentProblem([{ id: 'a', parentId: 'b' }, { id: 'b', parentId: null }], { id: 'b', parentId: 'a' })).toBe('job_family_cycle');
    expect(familyParentProblem(families, { id: 'quality', parentId: 'nowhere' })).toBe('job_family_unknown');
  });
});

describe('rank uniqueness per track', () => {
  const levels = [
    { id: 'p1', track: 'individual_contributor', rankInTrack: 3 },
    { id: 'm1', track: 'management', rankInTrack: 1 },
  ];

  it('finds the level that already holds the rank in the same track', () => {
    expect(rankHolder(levels, { id: 'p1b', track: 'individual_contributor', rankInTrack: 3 })?.id).toBe('p1');
  });

  it('allows the same rank on another track, and a level keeping its own rank', () => {
    expect(rankHolder(levels, { id: 'e1', track: 'executive', rankInTrack: 1 })).toBeNull();
    expect(rankHolder(levels, { id: 'm2', track: 'management', rankInTrack: 2 })).toBeNull();
    expect(rankHolder(levels, { id: 'p1', track: 'individual_contributor', rankInTrack: 3 })).toBeNull();
  });
});

describe('the ladder generator', () => {
  const p1 = { id: 'p1', code: 'P1', active: true };
  const p2 = { id: 'p2', code: 'P2', active: true };

  it('drafts one Job per level, coded from the prefix and the level, titled as written', () => {
    expect(ladderDrafts({ codePrefix: ' ana-qua ', lines: [{ level: p1, title: ' Analista de Qualidade Júnior ' }, { level: p2, title: 'Analista de Qualidade Sênior' }] })).toEqual({
      drafts: [
        { code: 'ANA-QUA-P1', title: 'Analista de Qualidade Júnior', levelId: 'p1' },
        { code: 'ANA-QUA-P2', title: 'Analista de Qualidade Sênior', levelId: 'p2' },
      ],
    });
  });

  it('refuses the whole ladder at the first bad line', () => {
    expect(ladderDrafts({ codePrefix: 'X', lines: [] })).toEqual({ problem: { rule: 'ladder_empty', index: null } });
    expect(ladderDrafts({ codePrefix: 'X', lines: [{ level: p1, title: 'A' }, { level: null, title: 'B' }] })).toEqual({ problem: { rule: 'job_level_unknown', index: 1 } });
    expect(ladderDrafts({ codePrefix: 'X', lines: [{ level: { ...p1, active: false }, title: 'A' }] })).toEqual({ problem: { rule: 'job_level_inactive', index: 0 } });
    expect(ladderDrafts({ codePrefix: 'X', lines: [{ level: p1, title: 'A' }, { level: p1, title: 'B' }] })).toEqual({ problem: { rule: 'ladder_duplicate_level', index: 1 } });
    expect(ladderDrafts({ codePrefix: 'X', lines: [{ level: p1, title: '  ' }] })).toEqual({ problem: { rule: 'required', index: 0 } });
  });
});

describe('the typical next Jobs', () => {
  const level = (id: string, track: ArchitectureLevelFacts['track'], rankInTrack: number, comparableRank: number | null, active = true): ArchitectureLevelFacts =>
    ({ id, name: id.toUpperCase(), track, rankInTrack, comparableRank, active });
  const levels = [
    level('p1', 'individual_contributor', 3, 3),
    level('p2', 'individual_contributor', 4, 4),
    level('m0', 'management', 1, 4, false),
    level('m1', 'management', 2, 4),
    level('m2', 'management', 3, 5),
  ];
  const job = (jobId: string, familyId: string | null, levelId: string | null): CatalogueJob => ({ jobId, code: jobId.toUpperCase(), title: jobId, familyId, levelId });
  const catalogue = [
    job('quality-junior', 'quality', 'p1'),
    job('quality-senior', 'quality', 'p2'),
    job('finance-senior', 'finance', 'p2'),
    job('coordinator', 'leadership', 'm1'),
    job('manager', 'leadership', 'm2'),
  ];

  it('offers the same family and track at the next rank', () => {
    expect(typicalNextJobs(catalogue[0]!, catalogue, levels)).toEqual([
      { jobId: 'quality-senior', code: 'QUALITY-SENIOR', title: 'quality-senior', levelName: 'P2', kind: 'next_rank' },
    ]);
    expect(typicalNextJobs(catalogue[3]!, catalogue, levels).map(next => [next.jobId, next.kind])).toEqual([['manager', 'next_rank']]);
  });

  it('offers the first active management level at the same comparable rank, in any family', () => {
    expect(typicalNextJobs(catalogue[1]!, catalogue, levels)).toEqual([
      { jobId: 'coordinator', code: 'COORDINATOR', title: 'coordinator', levelName: 'M1', kind: 'management' },
    ]);
  });

  it('offers nothing without a level, and no next rank without a family', () => {
    expect(typicalNextJobs(job('loose', null, null), catalogue, levels)).toEqual([]);
    expect(typicalNextJobs(job('no-family', null, 'p1'), catalogue, levels)).toEqual([]);
  });
});
