/**
 * The core anchors of the `ReviewAnchor` registry, registered from the group's composition file:
 *
 * - `admission`: the admission date plus `months` and `days` (both whole, default 0); one occurrence.
 * - `anniversary`: every year of the admission date; the last one and the next one.
 * - `trial_term_end`: the end of each trial term the contract terms carry, read through the trial
 *   terms port: the term in force today (or on the first day, for a relationship not started yet)
 *   and the extensions already recorded after it. An extension follows its term (`followsMoves`).
 *   Without a trial term there is no occurrence; with terms not known, `unknown`.
 */
import { z } from 'zod';
import { LocalDate } from '../../../kernel/time';
import { type AnchorOccurrence, admissionAnchorDate, anniversariesAround, trialOccurrence } from './domain/anchors';
import { type ReviewAnchor, programmeTrialOn } from './ports';

export const ADMISSION_ANCHOR = 'admission';
export const ANNIVERSARY_ANCHOR = 'anniversary';
export const TRIAL_TERM_END_ANCHOR = 'trial_term_end';

/** At most this many trial terms are read ahead (a first term and its extensions). */
const MAX_TERMS = 4;

const admissionParameters = z.object({
  months: z.number().int().min(0).max(120).optional(),
  days: z.number().int().min(0).max(1460).optional(),
}).strict();

const noParameters = z.object({}).strict();

function parsed<T extends Readonly<Record<string, unknown>>>(schema: z.ZodType<T>, input: unknown): T | null {
  const result = schema.safeParse(input ?? {});
  return result.success ? result.data : null;
}

export const admissionAnchor: ReviewAnchor = {
  code: ADMISSION_ANCHOR,
  labelKey: 'huvela.performance.anchors.admission',
  followsMoves: false,
  parameters: input => parsed(admissionParameters, input),
  async occurrences(_ctx, input) {
    const after = parsed(admissionParameters, input.parameters) ?? {};
    return [{ key: ADMISSION_ANCHOR, date: admissionAnchorDate(input.start, { months: after.months ?? 0, days: after.days ?? 0 }) }];
  },
};

export const anniversaryAnchor: ReviewAnchor = {
  code: ANNIVERSARY_ANCHOR,
  labelKey: 'huvela.performance.anchors.anniversary',
  followsMoves: false,
  parameters: input => parsed(noParameters, input),
  async occurrences(_ctx, input) {
    return anniversariesAround(input.start, input.today);
  },
};

export const trialTermEndAnchor: ReviewAnchor = {
  code: TRIAL_TERM_END_ANCHOR,
  labelKey: 'huvela.performance.anchors.trial_term_end',
  followsMoves: true,
  parameters: input => parsed(noParameters, input),
  async occurrences(ctx, input) {
    const term = await programmeTrialOn(ctx, { relationshipId: input.relationshipId, on: LocalDate.max(input.today, input.start) });
    if (term === 'unknown') return 'unknown';
    if (term === null) return [];
    const out: AnchorOccurrence[] = [trialOccurrence(term)];
    let last = term;
    while (out.length < MAX_TERMS) {
      const next = await programmeTrialOn(ctx, { relationshipId: input.relationshipId, on: LocalDate.addDays(last.end, 1) });
      if (next === 'unknown' || next === null || next.sequence <= last.sequence) break;
      out.push(trialOccurrence(next));
      last = next;
    }
    return out;
  },
};

/** The core anchors, in the order a form lists them. */
export const CORE_ANCHORS: readonly ReviewAnchor[] = [admissionAnchor, anniversaryAnchor, trialTermEndAnchor];
