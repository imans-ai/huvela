/**
 * The result of a review: the algorithm `performance.score.v1` (ADR 0102), pure, on exact
 * fractions, and the Explanation that recomputes it.
 *
 * 1. Each scale answer `v` on `[min, max]` becomes `(v − min) / (max − min)`.
 * 2. Within a Relation, per item, the answer given; "not applicable" and blanks are left out
 *    (an attributed Relation has one rater; anonymous groups average first).
 * 3. Per section and Relation: the weighted mean of its answered items, weights renormalised; a
 *    Relation that answered less than the section's minimum coverage of item weight (default half)
 *    contributes nothing to it.
 * 4. Per section: the weighted mean over the contributing Relations by the matrix weights,
 *    renormalised; a section with no contribution is excluded.
 * 5. Overall: the weighted mean over included computable sections, renormalised; when they cover
 *    less than half of the computable section weight there is no Computed Value.
 * 6. One rounding at the end: 0 to 100, two decimals, half up. `classify` reads that stored value
 *    against the Rating Scale's lower-inclusive cut-offs.
 *
 * `explain` writes every disclosed input with its weight and every exclusion with its reason;
 * `recompute` gives back the same value from the Explanation alone.
 */
import type { RatingLabel } from '../../templates/domain/scale';
import { hundredths } from '../../templates/domain/scale';
import type { Relation } from '../../templates/domain/definition';
import type { GoalSnapshot } from '../../templates/domain/goals';
import { type Fraction, decimalFraction, fraction, fractionText, parseFraction, percentText, weightedMean } from './fraction';
import type { PooledInput } from './pooling';

export const SCORE_ALGORITHM = 'performance.score.v1';

/** An answer as the engine returns it: a point, "not applicable", or nothing. */
export type ScoredAnswer = number | 'not_applicable' | null | undefined;

type ScoringRelation = Relation | 'pooled' | 'attainment';

export interface ScoringItem {
  readonly id: string;
  readonly weight: number;
  readonly min: number;
  readonly max: number;
}

export interface ScoringSection {
  readonly id: string;
  readonly weight: number;
  /** Commentary-only sections are shown and never counted. */
  readonly computable: boolean;
  /** In percent of the section's item weight (step 3 above). */
  readonly minCoverage: number;
  /** The Relations that answer it, with their matrix weight. */
  readonly relations: readonly { readonly relation: Relation; readonly weight: number }[];
  readonly items: readonly ScoringItem[];
}

export interface ScoringInput {
  readonly sections: readonly ScoringSection[];
  /** Each Relation's answers by item id; `null`: the Relation is not available (no self). */
  readonly answers: Readonly<Partial<Record<Relation, Readonly<Record<string, ScoredAnswer>> | null>>>;
  readonly anonymous?: PooledInput | null;
  readonly goalSections?: readonly { readonly id: string; readonly weight: number; readonly cap: number }[];
  readonly goals?: GoalSnapshot | null;
  readonly missingRatedGoals?: readonly string[];
}

export const EXCLUSION_REASONS = ['not_available', 'not_answered', 'below_coverage', 'no_contribution', 'not_computable', 'no_weight', 'insufficient_input', 'no_goals', 'unmeasured'] as const;
export type ExclusionReason = (typeof EXCLUSION_REASONS)[number];

export interface Exclusion {
  readonly section: string;
  readonly relation: ScoringRelation | null;
  readonly item: string | null;
  readonly reason: ExclusionReason | 'not_applicable';
}

/** One disclosed input: a normalised answer and the weight it carried. */
export interface ExplainedInput {
  readonly section: string;
  readonly relation: ScoringRelation;
  readonly item: string;
  /** The answer normalised to `[0, 1]`, as an exact fraction `n/d`. */
  readonly value: string;
  readonly weight: number;
}

export interface Explanation {
  readonly algorithm: typeof SCORE_ALGORITHM;
  readonly inputs: readonly ExplainedInput[];
  /** Matrix weights of the Relations that contributed, per section. */
  readonly relationWeights: readonly { readonly section: string; readonly relation: ScoringRelation; readonly weight: number }[];
  /** Weights of the computable sections that were included. */
  readonly sectionWeights: readonly { readonly section: string; readonly weight: number }[];
  /** The computable section weight the coverage rule is measured against. */
  readonly totalSectionWeight: number;
  readonly exclusions: readonly Exclusion[];
  /** 0 to 100, two decimals; `null`: not enough input for a suggestion. */
  readonly value: string | null;
}

export interface SectionResult {
  readonly id: string;
  /** `null` when excluded or commentary-only. */
  readonly value: Fraction | null;
}

export interface ComputedResult {
  readonly value: string | null;
  readonly sections: readonly SectionResult[];
  readonly explanation: Explanation;
}

function normalise(answer: number, item: ScoringItem): Fraction {
  const clamped = Math.min(Math.max(answer, item.min), item.max);
  return fraction(clamped - item.min, item.max - item.min);
}

/** The result of a review from its sections and answers, with its Explanation. */
export function computeResult(input: ScoringInput): ComputedResult {
  const inputs: ExplainedInput[] = [];
  const relationWeights: { section: string; relation: ScoringRelation; weight: number }[] = [];
  const sectionWeights: { section: string; weight: number }[] = [];
  const exclusions: Exclusion[] = [];
  const sections: SectionResult[] = [];
  let totalSectionWeight = 0;

  for (const entry of input.sections) {
    if (!entry.computable) {
      sections.push({ id: entry.id, value: null });
      continue;
    }
    if (entry.weight > 0) totalSectionWeight += entry.weight;
    const contributions: { value: Fraction; weight: Fraction }[] = [];
    const itemWeight = entry.items.reduce((sum, item) => sum + item.weight, 0);
    const attributed = entry.relations.filter(({ relation }) => relation === 'self' || relation === 'manager');
    const groups = (input.anonymous?.groups ?? []).flatMap((group) => {
      const members = entry.relations.filter(({ relation }) => group.relations.includes(relation));
      const first = members[0];
      return first ? [{ relation: input.anonymous?.cut === 'pooled' ? 'pooled' as const : first.relation, weight: members.reduce((sum, member) => sum + member.weight, 0), group }] : [];
    });
    if (input.anonymous?.cut === 'none' && attributed.length !== entry.relations.length) {
      exclusions.push({ section: entry.id, relation: 'pooled', item: null, reason: 'insufficient_input' });
    }
    for (const { relation, weight, group } of [...attributed.map(member => ({ ...member, group: null })), ...groups]) {
      const answers = relation === 'pooled' ? undefined : input.answers[relation];
      if (!group && (answers === null || answers === undefined)) {
        exclusions.push({ section: entry.id, relation, item: null, reason: answers === null ? 'not_available' : 'not_answered' });
        continue;
      }
      if (weight === 0) continue;
      const answered: { item: ScoringItem; value: Fraction }[] = [];
      for (const item of entry.items) {
        if (group) {
          const aggregate = group.items.find(value => value.item === item.id);
          if (aggregate?.suppressed === false && aggregate.sum !== undefined && aggregate.count > 0) {
            answered.push({ item, value: fraction(aggregate.sum - item.min * aggregate.count, aggregate.count * (item.max - item.min)) });
          }
          continue;
        }
        const answer = answers?.[item.id];
        if (answer === 'not_applicable') {
          exclusions.push({ section: entry.id, relation, item: item.id, reason: 'not_applicable' });
          continue;
        }
        if (typeof answer !== 'number') continue;
        answered.push({ item, value: normalise(answer, item) });
      }
      const answeredWeight = answered.reduce((sum, value) => sum + value.item.weight, 0);
      if (answered.length === 0 || answeredWeight * 100 < entry.minCoverage * itemWeight) {
        exclusions.push({ section: entry.id, relation, item: null, reason: answered.length === 0 ? 'not_answered' : 'below_coverage' });
        continue;
      }
      for (const value of answered) inputs.push({ section: entry.id, relation, item: value.item.id, value: fractionText(value.value), weight: value.item.weight });
      const mean = weightedMean(answered.map(value => ({ value: value.value, weight: decimalFraction(value.item.weight) })));
      if (mean === null) continue;
      contributions.push({ value: mean, weight: fraction(weight) });
      relationWeights.push({ section: entry.id, relation, weight });
    }
    const value = weightedMean(contributions);
    if (value === null) {
      exclusions.push({ section: entry.id, relation: null, item: null, reason: 'no_contribution' });
      sections.push({ id: entry.id, value: null });
      continue;
    }
    sections.push({ id: entry.id, value });
    if (entry.weight === 0) {
      exclusions.push({ section: entry.id, relation: null, item: null, reason: 'no_weight' });
      continue;
    }
    sectionWeights.push({ section: entry.id, weight: entry.weight });
  }

  for (const entry of input.goalSections ?? []) {
    const goals = input.goals?.goals ?? [];
    if (goals.length === 0) {
      exclusions.push({ section: entry.id, relation: null, item: null, reason: 'no_goals' });
      continue;
    }
    const measured = goals.flatMap((goal) => {
      if (goal.attainment === null) {
        exclusions.push({ section: entry.id, relation: null, item: goal.ref, reason: 'unmeasured' });
        return [];
      }
      const weight = goal.weight ?? 1;
      const value = decimalFraction(Math.max(0, Math.min(entry.cap, goal.attainment)));
      if (weight === 0) return [];
      inputs.push({ section: entry.id, relation: 'attainment', item: goal.ref, value: fractionText(value), weight });
      return [{ value, weight: decimalFraction(weight) }];
    });
    const value = weightedMean(measured);
    sections.push({ id: entry.id, value });
    if (value === null) continue;
    if (entry.weight > 0) {
      totalSectionWeight += entry.weight;
      relationWeights.push({ section: entry.id, relation: 'attainment', weight: 1 });
      sectionWeights.push({ section: entry.id, weight: entry.weight });
    }
  }
  for (const section of input.missingRatedGoals ?? []) {
    exclusions.push({ section, relation: null, item: null, reason: input.goals?.goals.length ? 'unmeasured' : 'no_goals' });
  }

  const explanation: Omit<Explanation, 'value'> = { algorithm: SCORE_ALGORITHM, inputs, relationWeights, sectionWeights, totalSectionWeight, exclusions };
  const value = overall(explanation, section => sections.find(entry => entry.id === section)?.value ?? null);
  return { value, sections, explanation: { ...explanation, value } };
}

/** Step 5 and 6, from the included sections' values. */
function overall(explanation: Omit<Explanation, 'value'>, valueOf: (section: string) => Fraction | null): string | null {
  const included = explanation.sectionWeights.reduce((sum, entry) => sum + entry.weight, 0);
  if (included === 0 || included * 2 < explanation.totalSectionWeight) return null;
  const mean = weightedMean(explanation.sectionWeights.map(entry => ({ value: valueOf(entry.section)!, weight: fraction(entry.weight) })));
  return mean === null ? null : mean.n > mean.d ? '100.00' : percentText(mean);
}

/** The value an Explanation states, recomputed from its inputs and weights alone. */
export function recompute(explanation: Explanation): string | null {
  const bySection = new Map<string, Fraction>();
  for (const { section } of explanation.sectionWeights) {
    const contributions = explanation.relationWeights
      .filter(entry => entry.section === section)
      .map((entry) => {
        const own = explanation.inputs.filter(input => input.section === section && input.relation === entry.relation);
        return { value: weightedMean(own.map(input => ({ value: parseFraction(input.value), weight: decimalFraction(input.weight) })))!, weight: fraction(entry.weight) };
      });
    const value = weightedMean(contributions);
    if (value) bySection.set(section, value);
  }
  return overall(explanation, section => bySection.get(section) ?? null);
}

/** The label a stored value falls in: the highest whose cut-off is at or below it (lower-inclusive). */
export function classify(value: string | null, labels: readonly RatingLabel[]): RatingLabel | null {
  if (value === null) return null;
  const target = hundredths(value);
  let found: RatingLabel | null = null;
  for (const label of [...labels].sort((a, b) => a.rank - b.rank)) {
    if (hundredths(label.from) <= target) found = label;
  }
  return found;
}

/** A section value from 0 to 1 as the label of the same scale (people see labels, never decimals). */
export function sectionLabel(value: Fraction | null, labels: readonly RatingLabel[]): RatingLabel | null {
  return value === null ? null : classify(percentText(value), labels);
}
