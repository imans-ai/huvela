/**
 * The scoring of a self-description instrument: per factor, the mean of its keyed items, a
 * reverse-keyed item read from the other end of the scale (6 − x on a scale from 1 to 5), to one
 * decimal, and only when every item of the factor was answered. There are no norms, so a score is
 * placed on a plain line between two poles and described by the sentence of the third it falls in;
 * nothing compares it with anyone else's.
 */

/** A factor as scoring needs it: its code and its items, each keyed straight or reversed. */
export interface FactorKey {
  readonly code: string;
  readonly items: readonly { readonly item: string; readonly reverse: boolean }[];
}

/** The answer scale: whole points from `min` to `max`. */
export interface AnswerScale {
  readonly min: number;
  readonly max: number;
}

export const FIVE_POINTS: AnswerScale = Object.freeze({ min: 1, max: 5 });

export interface FactorScore {
  readonly factor: string;
  /** `null` when an item of the factor was left unanswered (or an answer is off the scale). */
  readonly score: number | null;
}

/** One answer keyed for its factor: as given, or from the other end of the scale. */
export function keyed(answer: number, reverse: boolean, scale: AnswerScale = FIVE_POINTS): number {
  return reverse ? scale.min + scale.max - answer : answer;
}

const onScale = (value: unknown, scale: AnswerScale): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= scale.min && value <= scale.max;

/** The score of every factor, in the order given. */
export function factorScores(
  factors: readonly FactorKey[],
  answers: Readonly<Record<string, unknown>>,
  scale: AnswerScale = FIVE_POINTS,
): FactorScore[] {
  return factors.map((factor) => {
    if (factor.items.length === 0) return { factor: factor.code, score: null };
    let total = 0;
    for (const { item, reverse } of factor.items) {
      const answer = answers[item];
      if (!onScale(answer, scale)) return { factor: factor.code, score: null };
      total += keyed(answer, reverse, scale);
    }
    // The total is a whole number, so the tenth is exact before rounding (half up).
    return { factor: factor.code, score: Math.round((total * 10) / factor.items.length) / 10 };
  });
}

/** Where a score sits on the line between the two poles, from 0 (the low pole) to 1. */
export function positionOnLine(score: number, scale: AnswerScale = FIVE_POINTS): number {
  const position = (score - scale.min) / (scale.max - scale.min);
  return Math.min(1, Math.max(0, position));
}

/** The third of the line a score falls in (0, 1 or 2), whose sentence describes it. */
export function thirdOf(score: number, scale: AnswerScale = FIVE_POINTS): 0 | 1 | 2 {
  const position = positionOnLine(score, scale);
  if (position < 1 / 3) return 0;
  return position < 2 / 3 ? 1 : 2;
}
