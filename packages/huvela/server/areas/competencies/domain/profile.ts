/**
 * Profile resolution (ADR 0103), pure: the competencies a relationship is expected to show on a
 * date are the **union** of the competencies of every profile row set whose scope matches it; when
 * one competency is set by several scopes, the expected level comes from the most specific, in the
 * fixed order `job` > `family_level` > `job_level` > `job_family` > `leadership` > `organization`.
 * Each result says which scope it came from and which scopes it overrode, so the Job page and a
 * review can show it.
 */
import type { Id } from '../../../kernel/ids';
import type { ScopeKind } from '../schema';

/** The most specific first. */
export const SCOPE_PRECEDENCE: readonly ScopeKind[] = ['job', 'family_level', 'job_level', 'job_family', 'leadership', 'organization'];

/** A scope as stored: its kind and up to two references. */
export interface Scope {
  readonly kind: ScopeKind;
  /** The Job, Job Level or Job Family; the family of a `family_level` scope; `null` otherwise. */
  readonly refId: Id | null;
  /** The Job Level of a `family_level` scope; `null` otherwise. */
  readonly secondRefId: Id | null;
}

/** What a relationship (or a Job considered alone) is matched with. */
export interface ScopeFacts {
  readonly jobId: Id | null;
  readonly familyId: Id | null;
  readonly levelId: Id | null;
  /** Whether it manages others on the date (`people.reports` not empty). */
  readonly leads: boolean;
}

export interface ProfileRowSet {
  readonly profileId: Id;
  readonly scope: Scope;
  /** The row of the Timeline the set was read from. */
  readonly rowId: Id;
  readonly validFrom: string;
  readonly rows: readonly { readonly competencyId: Id; readonly expectedLevel: number }[];
}

export interface ProfileSource {
  readonly profileId: Id;
  readonly scope: Scope;
  readonly rowId: Id;
  readonly validFrom: string;
  readonly expectedLevel: number;
}

export interface ResolvedExpectation {
  readonly competencyId: Id;
  readonly expectedLevel: number;
  /** The scope the level came from. */
  readonly source: ProfileSource;
  /** The less specific scopes that also set this competency, most specific first. */
  readonly overridden: readonly ProfileSource[];
}

/** The key that makes one profile per scope. */
export function scopeKey(scope: Scope): string {
  return `${scope.kind}:${scope.refId ?? ''}:${scope.secondRefId ?? ''}`;
}

/** Whether a scope's shape is complete: which references each kind takes. */
export function scopeShapeIssue(scope: Scope): 'ref_required' | 'ref_not_allowed' | 'second_ref_required' | 'second_ref_not_allowed' | null {
  const needsRef = scope.kind !== 'organization' && scope.kind !== 'leadership';
  if (needsRef && scope.refId === null) return 'ref_required';
  if (!needsRef && scope.refId !== null) return 'ref_not_allowed';
  if (scope.kind === 'family_level' && scope.secondRefId === null) return 'second_ref_required';
  if (scope.kind !== 'family_level' && scope.secondRefId !== null) return 'second_ref_not_allowed';
  return null;
}

/** Whether a scope applies to the facts. */
export function scopeMatches(scope: Scope, facts: ScopeFacts): boolean {
  switch (scope.kind) {
    case 'organization':
      return true;
    case 'leadership':
      return facts.leads;
    case 'job_family':
      return facts.familyId !== null && scope.refId === facts.familyId;
    case 'job_level':
      return facts.levelId !== null && scope.refId === facts.levelId;
    case 'family_level':
      return facts.familyId !== null && facts.levelId !== null && scope.refId === facts.familyId && scope.secondRefId === facts.levelId;
    case 'job':
      return facts.jobId !== null && scope.refId === facts.jobId;
  }
}

const rank = (kind: ScopeKind): number => SCOPE_PRECEDENCE.indexOf(kind);

/**
 * The resolved profile: one entry per competency of any matching row set, its level from the most
 * specific matching scope. Ordered by competency id, for a stable output; callers sort for display.
 */
export function resolveExpectations(sets: readonly ProfileRowSet[], facts: ScopeFacts): ResolvedExpectation[] {
  const matching = sets.filter(set => scopeMatches(set.scope, facts)).sort((a, b) => rank(a.scope.kind) - rank(b.scope.kind));
  const byCompetency = new Map<Id, ProfileSource[]>();
  for (const set of matching) {
    for (const row of set.rows) {
      const sources = byCompetency.get(row.competencyId) ?? [];
      sources.push({ profileId: set.profileId, scope: set.scope, rowId: set.rowId, validFrom: set.validFrom, expectedLevel: row.expectedLevel });
      byCompetency.set(row.competencyId, sources);
    }
  }
  const resolved: ResolvedExpectation[] = [];
  for (const [competencyId, sources] of byCompetency) {
    const [source, ...overridden] = sources;
    if (!source) continue;
    resolved.push({ competencyId, expectedLevel: source.expectedLevel, source, overridden });
  }
  return resolved.sort((a, b) => a.competencyId.localeCompare(b.competencyId));
}

/** Refuses a row set that names a competency twice or a level below 1; returns the first issue. */
export function rowSetIssue(rows: readonly { readonly competencyId: string; readonly expectedLevel: number }[]): { readonly issue: 'duplicate_competency' | 'level_invalid'; readonly index: number } | null {
  const seen = new Set<string>();
  for (const [index, row] of rows.entries()) {
    if (seen.has(row.competencyId)) return { issue: 'duplicate_competency', index };
    seen.add(row.competencyId);
    if (!Number.isInteger(row.expectedLevel) || row.expectedLevel < 1) return { issue: 'level_invalid', index };
  }
  return null;
}
