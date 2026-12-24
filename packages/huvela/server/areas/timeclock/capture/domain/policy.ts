/**
 * The Punch Policy rules (ADR 0045), pure.
 *
 * - Location is off by default; `zone_only` is preferred to `coordinates`.
 * - `coordinates` or a photo needs a recorded impact assessment and a published notice.
 * - Capture Evidence is kept between a floor (the statement response window plus 90 days, taken
 *   here as four months) and a ceiling (the punch's own retention, taken as 60 months); default 12.
 * - Refusing location or photo never prevents a punch: what the device did not send is `unknown`.
 */
import { LocalDate } from '../../../../kernel/time';
import type { LocationMode, PhotoMode, PunchMethod } from '../schema';

export const DEFAULT_EVIDENCE_MONTHS = 12;
export const EVIDENCE_MONTHS_FLOOR = 4;
export const EVIDENCE_MONTHS_CEILING = 60;

export interface PolicyShape {
  readonly methods: readonly PunchMethod[];
  readonly location: LocationMode;
  readonly photo: PhotoMode;
  readonly noticeText: string | null;
  readonly assessmentRecorded: boolean;
  readonly evidenceRetentionMonths: number;
}

/** What the core assumes for an Establishment without a policy: browser and phone punch, nothing captured. */
export const DEFAULT_POLICY: PolicyShape = Object.freeze({
  methods: Object.freeze(['web', 'mobile', 'import'] as const),
  location: 'off',
  photo: 'off',
  noticeText: null,
  assessmentRecorded: false,
  evidenceRetentionMonths: DEFAULT_EVIDENCE_MONTHS,
});

export type PolicyProblem = 'notice_required' | 'assessment_required' | 'retention_out_of_bounds' | 'no_method';

/** The rules a new policy version breaks, empty when it may be saved. */
export function policyProblems(policy: PolicyShape): PolicyProblem[] {
  const problems: PolicyProblem[] = [];
  if (policy.methods.length === 0) problems.push('no_method');
  const captures = policy.location !== 'off' || policy.photo !== 'off';
  if (captures && (policy.noticeText === null || policy.noticeText.trim() === '')) problems.push('notice_required');
  if ((policy.location === 'coordinates' || policy.photo !== 'off') && !policy.assessmentRecorded) problems.push('assessment_required');
  if (!Number.isInteger(policy.evidenceRetentionMonths)
    || policy.evidenceRetentionMonths < EVIDENCE_MONTHS_FLOOR
    || policy.evidenceRetentionMonths > EVIDENCE_MONTHS_CEILING) {
    problems.push('retention_out_of_bounds');
  }
  return problems;
}

/** The position a device sent at the punch, if the worker allowed it. */
export interface Position {
  readonly latitude: number;
  readonly longitude: number;
  readonly accuracy: number | null;
}

/** What a punch keeps of the place under a policy. Coordinates survive only under `coordinates`. */
export interface PlaceOutcome {
  readonly zone: 'inside' | 'outside' | 'unknown' | 'not_evaluated';
  readonly keepCoordinates: Position | null;
}

/**
 * The place outcome: nothing under `off`; under `zone_only` the zone result alone (the zones are
 * evaluated by the caller, `null` when none is configured); under `coordinates` the position too.
 */
export function placeOutcome(mode: LocationMode, position: Position | null, zoneResult: 'inside' | 'outside' | null): PlaceOutcome {
  if (mode === 'off') return { zone: 'not_evaluated', keepCoordinates: null };
  if (position === null) return { zone: 'unknown', keepCoordinates: null };
  const zone = zoneResult ?? 'unknown';
  return { zone, keepCoordinates: mode === 'coordinates' ? position : null };
}

/** The day Capture Evidence taken on a date may be deleted. */
export function disposeOn(punchDate: LocalDate, months: number): LocalDate {
  return LocalDate.addMonths(punchDate, months);
}

/** The text a commitment is computed from: the salt and every captured value, in a fixed order. */
export function commitmentText(input: { salt: string; position: Position | null; photoDocumentId: string | null; ipAddress: string | null }): string {
  return [
    'huvela-capture-evidence-v1',
    input.salt,
    input.position === null ? 'null' : `${input.position.latitude},${input.position.longitude},${input.position.accuracy ?? 'null'}`,
    input.photoDocumentId ?? 'null',
    input.ipAddress ?? 'null',
  ].join('\n');
}
