/**
 * The content of a Pay Structure version or draft: one Pay Range per grade, minimum ≤ midpoint ≤
 * maximum, optional ordered Steps whose first is the minimum and last the maximum. Checks, and the
 * draft tools that only ever produce explicit values: uplift by a percentage with per-grade
 * overrides and a rounding step, derive from another version by a factor, and compare two versions
 * grade by grade. Pure.
 */
import type { RangeContent, StepContent, StructureContent } from '../schema';
import { type Scaled, compare, format, isDecimal, minus, parse, times, upliftFactor } from './decimal';

export interface ContentIssue {
  readonly path: readonly string[];
  /** The rule broken, a key under `huvela.compensation.structures.errors`. */
  readonly rule: string;
}

const STEP_CODE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,15}$/;

/** Every issue of a content against the grades that exist; an empty list means it may be published. */
export function contentIssues(content: StructureContent, gradeIds: ReadonlySet<string>): ContentIssue[] {
  const issues: ContentIssue[] = [];
  const seen = new Set<string>();
  content.ranges.forEach((range, index) => {
    const at = (...rest: string[]) => ['ranges', String(index), ...rest];
    if (!gradeIds.has(range.gradeId)) issues.push({ path: at('gradeId'), rule: 'grade_unknown' });
    if (seen.has(range.gradeId)) issues.push({ path: at('gradeId'), rule: 'grade_twice' });
    seen.add(range.gradeId);
    const amounts = { min: range.min, midpoint: range.midpoint, max: range.max };
    let valid = true;
    for (const [field, value] of Object.entries(amounts)) {
      if (!isDecimal(value) || parse(value) <= 0n) {
        issues.push({ path: at(field), rule: 'amount_positive' });
        valid = false;
      }
    }
    if (!valid) return;
    const min = parse(range.min);
    const mid = parse(range.midpoint);
    const max = parse(range.max);
    if (compare(min, mid) > 0 || compare(mid, max) > 0) issues.push({ path: at('midpoint'), rule: 'range_order' });
    if (range.steps.length === 0) return;
    if (range.steps.length === 1) issues.push({ path: at('steps'), rule: 'steps_at_least_two' });
    const codes = new Set<string>();
    let previous: Scaled | null = null;
    range.steps.forEach((step, stepIndex) => {
      const stepAt = (field: string) => at('steps', String(stepIndex), field);
      if (!STEP_CODE.test(step.code)) issues.push({ path: stepAt('code'), rule: 'step_code' });
      if (codes.has(step.code)) issues.push({ path: stepAt('code'), rule: 'step_code_twice' });
      codes.add(step.code);
      if (!isDecimal(step.value)) {
        issues.push({ path: stepAt('value'), rule: 'amount_positive' });
        return;
      }
      const value = parse(step.value);
      if (previous !== null && compare(value, previous) <= 0) issues.push({ path: stepAt('value'), rule: 'steps_ascending' });
      previous = value;
    });
    const first = range.steps[0];
    const last = range.steps[range.steps.length - 1];
    if (first && isDecimal(first.value) && compare(parse(first.value), min) !== 0) issues.push({ path: at('steps', '0', 'value'), rule: 'first_step_minimum' });
    if (last && isDecimal(last.value) && compare(parse(last.value), max) !== 0) {
      issues.push({ path: at('steps', String(range.steps.length - 1), 'value'), rule: 'last_step_maximum' });
    }
  });
  return issues;
}

/** How draft tools round the values they compute: to a number of places, or to a multiple. */
export interface DraftRounding {
  /** Decimal places kept (2 for cents, 0 for whole units). */
  readonly places: number;
  /** Rounds to a multiple of this amount after the places (`"10"`: to tens), when given. */
  readonly multiple?: string | null;
}

function rounded(value: Scaled, rounding: DraftRounding): string {
  if (rounding.multiple && isDecimal(rounding.multiple) && parse(rounding.multiple) > 0n) {
    const step = parse(rounding.multiple);
    const count = (value + step / 2n) / step;
    return format(count * step, rounding.places);
  }
  return format(value, rounding.places);
}

function scaled(range: RangeContent, factor: Scaled, rounding: DraftRounding): RangeContent {
  const scale = (value: string) => rounded(times(parse(value), factor), rounding);
  const min = scale(range.min);
  const max = scale(range.max);
  const steps: StepContent[] = range.steps.map((step, index) => ({
    code: step.code,
    // The ends stay the range's ends after rounding, so the content stays valid.
    value: index === 0 ? min : index === range.steps.length - 1 ? max : scale(step.value),
  }));
  return { gradeId: range.gradeId, min, midpoint: scale(range.midpoint), max, steps };
}

/**
 * Raises every range by `percent` (a decimal string, `"4.5"`), or by the grade's own override, and
 * rounds each value once at the end. Grades left out of the content are left out of the result.
 */
export function uplift(content: StructureContent, input: { percent: string; overrides?: Readonly<Record<string, string>>; rounding: DraftRounding }): StructureContent {
  return {
    ranges: content.ranges.map(range => scaled(range, upliftFactor(input.overrides?.[range.gradeId] ?? input.percent), input.rounding)),
  };
}

/** Multiplies every value by a factor (`"0.88"`), materialising explicit values: no live differential. */
export function derive(content: StructureContent, input: { factor: string; rounding: DraftRounding }): StructureContent {
  const factor = parse(input.factor);
  return { ranges: content.ranges.map(range => scaled(range, factor, input.rounding)) };
}

export interface GradeDelta {
  readonly gradeId: string;
  /** `added` or `removed` when only one side has the grade. */
  readonly change: 'changed' | 'unchanged' | 'added' | 'removed';
  readonly before: Pick<RangeContent, 'min' | 'midpoint' | 'max'> | null;
  readonly after: Pick<RangeContent, 'min' | 'midpoint' | 'max'> | null;
  /** After minus before, per value, when both exist. */
  readonly delta: { readonly min: string; readonly midpoint: string; readonly max: string } | null;
  /** True when the minimum falls: the four-eyes variant of publication asks for a second person then. */
  readonly minimumFalls: boolean;
}

/** Compares two contents grade by grade. */
export function compareContents(before: StructureContent | null, after: StructureContent): GradeDelta[] {
  const old = new Map((before?.ranges ?? []).map(range => [range.gradeId, range]));
  const out: GradeDelta[] = [];
  for (const range of after.ranges) {
    const previous = old.get(range.gradeId) ?? null;
    old.delete(range.gradeId);
    const now = { min: range.min, midpoint: range.midpoint, max: range.max };
    if (!previous) {
      out.push({ gradeId: range.gradeId, change: 'added', before: null, after: now, delta: null, minimumFalls: false });
      continue;
    }
    const delta = {
      min: format(minus(parse(range.min), parse(previous.min)), 2),
      midpoint: format(minus(parse(range.midpoint), parse(previous.midpoint)), 2),
      max: format(minus(parse(range.max), parse(previous.max)), 2),
    };
    const same = delta.min === '0.00' && delta.midpoint === '0.00' && delta.max === '0.00';
    out.push({
      gradeId: range.gradeId,
      change: same ? 'unchanged' : 'changed',
      before: { min: previous.min, midpoint: previous.midpoint, max: previous.max },
      after: now,
      delta,
      minimumFalls: compare(parse(range.min), parse(previous.min)) < 0,
    });
  }
  for (const range of old.values()) {
    out.push({ gradeId: range.gradeId, change: 'removed', before: { min: range.min, midpoint: range.midpoint, max: range.max }, after: null, delta: null, minimumFalls: true });
  }
  return out;
}

/** The range of a grade in a content, or `null`. */
export const rangeOf = (content: StructureContent, gradeId: string): RangeContent | null =>
  content.ranges.find(range => range.gradeId === gradeId) ?? null;
