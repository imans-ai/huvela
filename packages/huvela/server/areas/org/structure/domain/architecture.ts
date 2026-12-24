/**
 * The rules of job architecture (ADR 0060), pure: the two-tier family rule, rank uniqueness inside
 * a Career Track, the ladder generator's drafts and the typical next Jobs. The `structure` group's
 * commands and import sheets call them; nothing here reads a table.
 */

/** A family as the two-tier rule sees it. */
export interface FamilyNode {
  readonly id: string;
  readonly parentId: string | null;
}

export type FamilyParentProblem = 'job_family_cycle' | 'job_family_unknown' | 'job_family_two_tiers';

/**
 * Why a family cannot take `parentId` as its family group, or `null`. A family group is a family
 * with children; there are two tiers at most, so the group has no group of its own and a family
 * that already has children cannot join one. A family is never its own group.
 */
export function familyParentProblem(families: readonly FamilyNode[], family: FamilyNode): FamilyParentProblem | null {
  if (family.parentId === null) return null;
  if (family.parentId === family.id) return 'job_family_cycle';
  const parent = families.find(other => other.id === family.parentId);
  if (!parent) return 'job_family_unknown';
  if (parent.parentId !== null) return parent.parentId === family.id ? 'job_family_cycle' : 'job_family_two_tiers';
  if (families.some(other => other.id !== family.id && other.parentId === family.id)) return 'job_family_two_tiers';
  return null;
}

/** A level as rank uniqueness sees it. */
export interface RankedLevel {
  readonly id: string;
  readonly track: string;
  readonly rankInTrack: number;
}

/** The other level that already holds the candidate's rank in its track, or `null`. */
export function rankHolder<L extends RankedLevel>(levels: readonly L[], candidate: RankedLevel): L | null {
  return levels.find(level => level.id !== candidate.id && level.track === candidate.track && level.rankInTrack === candidate.rankInTrack) ?? null;
}

/** A level the ladder generator may use. */
export interface LadderLevel {
  readonly id: string;
  readonly code: string;
  readonly active: boolean;
}

/** One Job the ladder will create. */
export interface LadderDraft {
  readonly code: string;
  readonly title: string;
  readonly levelId: string;
}

export type LadderProblem
  = | { readonly rule: 'ladder_empty'; readonly index: null }
    | { readonly rule: 'job_level_unknown' | 'job_level_inactive' | 'ladder_duplicate_level' | 'required'; readonly index: number };

/**
 * The Jobs of a ladder: one per chosen level, coded `<prefix>-<level code>` and titled as the user
 * wrote it (a title is authored, never built from the level). All or none: the first problem
 * refuses the whole ladder, naming the line.
 */
export function ladderDrafts(input: {
  readonly codePrefix: string;
  readonly lines: readonly { readonly level: LadderLevel | null; readonly title: string }[];
}): { readonly drafts: readonly LadderDraft[] } | { readonly problem: LadderProblem } {
  if (input.lines.length === 0) return { problem: { rule: 'ladder_empty', index: null } };
  const prefix = input.codePrefix.trim().toUpperCase();
  const seen = new Set<string>();
  const drafts: LadderDraft[] = [];
  for (const [index, line] of input.lines.entries()) {
    if (!line.level) return { problem: { rule: 'job_level_unknown', index } };
    if (!line.level.active) return { problem: { rule: 'job_level_inactive', index } };
    if (seen.has(line.level.id)) return { problem: { rule: 'ladder_duplicate_level', index } };
    seen.add(line.level.id);
    const title = line.title.trim();
    if (title.length === 0) return { problem: { rule: 'required', index } };
    drafts.push({ code: `${prefix}-${line.level.code}`, title, levelId: line.level.id });
  }
  return { drafts };
}

/** A level as the typical next Jobs read it. */
export interface ArchitectureLevelFacts {
  readonly id: string;
  readonly name: string;
  readonly track: 'individual_contributor' | 'management' | 'executive';
  readonly rankInTrack: number;
  readonly comparableRank: number | null;
  readonly active: boolean;
}

/** A Job of the catalogue on the date read. */
export interface CatalogueJob {
  readonly jobId: string;
  readonly code: string;
  readonly title: string;
  readonly familyId: string | null;
  readonly levelId: string | null;
}

export interface NextJob {
  readonly jobId: string;
  readonly code: string;
  readonly title: string;
  readonly levelName: string;
  /** `next_rank`: same family and track at the next rank; `management`: the first management level at the same comparable rank. */
  readonly kind: 'next_rank' | 'management';
}

/**
 * The typical next Jobs of a Job: the Jobs of the same family and track at the next rank, and, from
 * an individual-contributor level, the Jobs at the first active management level of the same
 * comparable rank, whatever their family. "Typical" is a possible comparison, never a promised
 * route; a Job without a level has none. Sorted by title.
 */
export function typicalNextJobs(job: CatalogueJob, catalogue: readonly CatalogueJob[], levels: readonly ArchitectureLevelFacts[]): NextJob[] {
  const levelOf = (id: string | null) => (id === null ? null : levels.find(level => level.id === id) ?? null);
  const level = levelOf(job.levelId);
  if (!level) return [];
  const next: NextJob[] = [];
  const others = catalogue.filter(other => other.jobId !== job.jobId);
  if (job.familyId !== null) {
    for (const other of others) {
      const otherLevel = levelOf(other.levelId);
      if (!otherLevel || other.familyId !== job.familyId) continue;
      if (otherLevel.track === level.track && otherLevel.rankInTrack === level.rankInTrack + 1) {
        next.push({ jobId: other.jobId, code: other.code, title: other.title, levelName: otherLevel.name, kind: 'next_rank' });
      }
    }
  }
  if (level.track === 'individual_contributor' && level.comparableRank !== null) {
    const first = levels
      .filter(candidate => candidate.active && candidate.track === 'management' && candidate.comparableRank === level.comparableRank)
      .sort((a, b) => a.rankInTrack - b.rankInTrack)[0];
    if (first) {
      for (const other of others) {
        if (other.levelId === first.id) next.push({ jobId: other.jobId, code: other.code, title: other.title, levelName: first.name, kind: 'management' });
      }
    }
  }
  return next.sort((a, b) => a.title.localeCompare(b.title));
}
