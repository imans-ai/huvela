/**
 * Competency Standing and assessment supersession, pure (ADR 0103).
 *
 * - The standing of a relationship on a date: per competency, the expected level of the resolved
 *   profile, the latest assessed level on or before the date that is still in force (neither
 *   superseded nor withdrawn), and the gap (assessed minus expected) when the two levels are on
 *   comparable scale versions. A competency assessed but no longer expected is still listed.
 * - Supersession: a newer version of the same source replaces, competency by competency, what the
 *   older version recorded; a competency the newer version no longer rates is superseded with no
 *   replacement.
 */
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';

export interface ActiveAssessment {
  readonly id: Id;
  readonly competencyId: Id;
  readonly competencyVersionId: Id;
  readonly scaleVersionId: Id;
  readonly level: number;
  readonly assessedOn: LocalDate;
  readonly sourceKind: string;
  readonly sourceId: Id;
  readonly sourceVersion: number;
  /** Tie-breaker between two assessments of the same day. */
  readonly recordedAt: string;
}

export interface Expectation {
  readonly competencyId: Id;
  readonly expectedLevel: number;
  /** The scale version the expected level is read on (the competency's current version's). */
  readonly scaleVersionId: Id;
}

export interface StandingEntry {
  readonly competencyId: Id;
  readonly expectedLevel: number | null;
  readonly expectedScaleVersionId: Id | null;
  readonly assessed: ActiveAssessment | null;
  /** Assessed minus expected; `null` without both or when their scales are not comparable. */
  readonly gap: number | null;
  /** Both levels exist but their scale versions are not comparable. */
  readonly incomparable: boolean;
}

const later = (a: ActiveAssessment, b: ActiveAssessment) => (a.assessedOn === b.assessedOn ? a.recordedAt > b.recordedAt : a.assessedOn > b.assessedOn);

/** The latest assessment per competency on or before `date`. */
export function latestByCompetency(assessments: readonly ActiveAssessment[], date: LocalDate): Map<Id, ActiveAssessment> {
  const latest = new Map<Id, ActiveAssessment>();
  for (const assessment of assessments) {
    if (assessment.assessedOn > date) continue;
    const current = latest.get(assessment.competencyId);
    if (!current || later(assessment, current)) latest.set(assessment.competencyId, assessment);
  }
  return latest;
}

/** The standing: every expected competency, then every assessed one not expected. */
export function standingOf(
  expectations: readonly Expectation[],
  assessments: readonly ActiveAssessment[],
  date: LocalDate,
  comparable: (a: Id, b: Id) => boolean,
): StandingEntry[] {
  const latest = latestByCompetency(assessments, date);
  const entries: StandingEntry[] = [];
  for (const expectation of expectations) {
    const assessed = latest.get(expectation.competencyId) ?? null;
    const both = assessed !== null;
    const fits = both && comparable(assessed.scaleVersionId, expectation.scaleVersionId);
    entries.push({
      competencyId: expectation.competencyId,
      expectedLevel: expectation.expectedLevel,
      expectedScaleVersionId: expectation.scaleVersionId,
      assessed,
      gap: fits ? assessed.level - expectation.expectedLevel : null,
      incomparable: both && !fits,
    });
    latest.delete(expectation.competencyId);
  }
  for (const assessed of latest.values()) {
    entries.push({ competencyId: assessed.competencyId, expectedLevel: null, expectedScaleVersionId: null, assessed, gap: null, incomparable: false });
  }
  return entries;
}

export interface SupersessionPlan {
  /** Older rows replaced by a new row of the same competency: old id → competency id. */
  readonly replaced: ReadonlyMap<Id, Id>;
  /** Older rows of competencies the new version no longer rates. */
  readonly dropped: readonly Id[];
}

/**
 * What a newer version of a source does to the rows its older versions recorded: each older row in
 * force is replaced by the new row of its competency, or dropped when the new version does not rate
 * that competency. Rows of a newer or equal version are left alone.
 */
export function supersessionPlan(
  older: readonly { readonly id: Id; readonly competencyId: Id; readonly sourceVersion: number }[],
  newVersion: number,
  newCompetencies: ReadonlySet<Id>,
): SupersessionPlan {
  const replaced = new Map<Id, Id>();
  const dropped: Id[] = [];
  for (const row of older) {
    if (row.sourceVersion >= newVersion) continue;
    if (newCompetencies.has(row.competencyId)) replaced.set(row.id, row.competencyId);
    else dropped.push(row.id);
  }
  return { replaced, dropped };
}
