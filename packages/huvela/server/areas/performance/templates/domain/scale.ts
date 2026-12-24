/**
 * Rating Scales (ADR 0102): the labels a Decided Rating is chosen from,
 * each with the lowest Computed Value (0 to 100, two decimals) it suggests. Pure.
 *
 * A scale has two to seven labels, ranked from 1 upwards, the first starting at 0 and every next one
 * higher; cut-offs are lower-inclusive (a value equal to a cut-off falls in the higher label).
 */
import { z } from 'zod';

const MAX_LABELS = 7;

/** A value from 0 to 100 with at most two decimals, as text (ADR 0013: never a float stored). */
export const CUT_OFF = /^(100(\.0{1,2})?|\d{1,2}(\.\d{1,2})?)$/;

const text = z.record(z.string().regex(/^[a-z]{2}(-[a-z]{2})?$/), z.string().trim().min(1).max(200))
  .refine(value => Object.keys(value).length > 0, 'A text has at least one locale');

export const ratingLabelSchema = z.object({
  code: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  name: text,
  description: text.optional(),
  from: z.string().regex(CUT_OFF),
}).strict();

export type RatingLabelInput = z.infer<typeof ratingLabelSchema>;

/** A label as stored: with its rank, 1 the lowest. */
export interface RatingLabel extends RatingLabelInput {
  readonly rank: number;
}

/** Hundredths of a cut-off, for comparisons. */
export const hundredths = (value: string): number => {
  const [whole = '0', decimals = ''] = value.split('.');
  return Number(whole) * 100 + Number(decimals.padEnd(2, '0'));
};

/** What is wrong with a list of labels, lowest first; empty when it is a scale. */
export function scaleProblems(labels: readonly RatingLabelInput[]): string[] {
  const problems: string[] = [];
  if (labels.length < 2 || labels.length > MAX_LABELS) problems.push('label_count');
  if (new Set(labels.map(label => label.code)).size !== labels.length) problems.push('label_repeated');
  if (labels[0] && hundredths(labels[0].from) !== 0) problems.push('first_label_from_zero');
  for (let index = 1; index < labels.length; index += 1) {
    if (hundredths(labels[index]!.from) <= hundredths(labels[index - 1]!.from)) problems.push('cut_offs_ascending');
  }
  return [...new Set(problems)];
}

/** The labels with their ranks. */
export const rankLabels = (labels: readonly RatingLabelInput[]): RatingLabel[] => labels.map((label, index) => ({ ...label, rank: index + 1 }));
