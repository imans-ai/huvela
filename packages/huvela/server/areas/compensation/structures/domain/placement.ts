/**
 * The Pay Placement as a Movement carries it: `{ stepCode, gradeOverride }`, both optional. Empty
 * means "derive from the Job": the grade comes from the Job Grade Mapping and no Step is held. A
 * grade override names a grade and the reason it differs from the Job's. Shaping only: whether the
 * Step exists in the range and the grade is active is checked against the data by the fact group.
 * Pure.
 */
import type { GradeOverride } from '../schema';

export interface PayPlacementFact {
  /** The code of a Step of the range that applies, or `null`. */
  readonly stepCode: string | null;
  /** An exceptional grade and why, or `null` to derive the grade from the Job. */
  readonly gradeOverride: GradeOverride | null;
}

/** "Derive from the Job". */
export const EMPTY_PLACEMENT: PayPlacementFact = { stepCode: null, gradeOverride: null };

export interface PlacementIssue {
  readonly field: readonly string[];
  /** A key under `huvela.compensation.structures.errors`. */
  readonly rule: string;
}

const STEP_CODE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,15}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LONGEST_REASON = 500;

const textOf = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null);

/** Shapes a proposed value; a missing or empty value is the empty placement. */
export function shapePlacement(proposed: unknown): { readonly value: PayPlacementFact; readonly issues: readonly PlacementIssue[] } {
  if (proposed === null || proposed === undefined) return { value: EMPTY_PLACEMENT, issues: [] };
  if (typeof proposed !== 'object' || Array.isArray(proposed)) return { value: EMPTY_PLACEMENT, issues: [{ field: [], rule: 'placement_shape' }] };
  const record = proposed as Readonly<Record<string, unknown>>;
  const issues: PlacementIssue[] = [];
  const stepCode = textOf(record.stepCode);
  if (stepCode !== null && !STEP_CODE.test(stepCode)) issues.push({ field: ['stepCode'], rule: 'step_code_format' });
  let gradeOverride: GradeOverride | null = null;
  const override = record.gradeOverride;
  if (override !== null && override !== undefined) {
    const item = typeof override === 'object' && !Array.isArray(override) ? override as Readonly<Record<string, unknown>> : {};
    const gradeId = textOf(item.gradeId);
    const reason = textOf(item.reason);
    if (gradeId === null || !UUID.test(gradeId)) issues.push({ field: ['gradeOverride', 'gradeId'], rule: 'grade_unknown' });
    if (reason === null) issues.push({ field: ['gradeOverride', 'reason'], rule: 'override_reason_required' });
    else if (reason.length > LONGEST_REASON) issues.push({ field: ['gradeOverride', 'reason'], rule: 'override_reason_long' });
    if (gradeId !== null && reason !== null) gradeOverride = { gradeId, reason };
  }
  return { value: { stepCode, gradeOverride }, issues };
}

/** Whether a placement says nothing beyond the Job's own grade. */
export const isEmptyPlacement = (value: PayPlacementFact | null): boolean => value === null || (value.stepCode === null && value.gradeOverride === null);
