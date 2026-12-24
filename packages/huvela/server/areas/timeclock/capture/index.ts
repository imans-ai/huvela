/**
 * Operation group `capture` of the `timeclock` area, server side (ADR 0045): Punch Policies and
 * Capture Evidence, re-exported by the area's entry point.
 *
 * - `savePunchPolicy`, `punchPolicies`: an Establishment's versioned policy (location off by
 *   default; `coordinates` or a photo only with a notice and a recorded impact assessment).
 * - `captureEvidence(ctx, { journalId, mine?, reason? })`: coordinates and IP of one punch, read by
 *   the worker (their own) or a holder of `huvela.protected.read` with a reason; always logged.
 *
 * Hidden: the commitment the punch's hash covers instead of the evidence, the salt, the zone
 * evaluation, the evidence's own retention date.
 */
export { punchPolicies, savePunchPolicy } from './policies';
export type { PunchPolicyView, SavePunchPolicyInput } from './policies';
export { captureEvidence } from './evidence';
export type { CaptureEvidenceView } from './evidence';
export { LOCATION_MODES, PHOTO_MODES, PUNCH_METHODS } from './schema';
export type { LocationMode, PhotoMode, PunchMethod } from './schema';
export { captureEvidenceKind, punchPolicyKind } from './kinds';
export { registerCapture } from './registration';
export * as captureInputs from './inputs';
