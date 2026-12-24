/**
 * Operation group `requirements/completeness` of the `people` area, server side: Record
 * Completeness, re-exported by the area's entry point.
 *
 * - `completeness(ctx, { relationshipIds, purpose, date })`: the stable read, batched, computed and
 *   never stored: findings `{ requirement, status: missing | invalid | unverified | expiring,
 *   severity: block | warn, source, blocks, fix }` for `confirmation` and for the purposes other
 *   areas register (`registerCompletenessPurpose`). An unsupported pack capability or an
 *   unregistered purpose is a finding, never hidden.
 * - Screens: `completenessOf` (the Person Record and "My record"), `teamCompleteness` ("My team":
 *   counts only).
 * - Requirement Exemptions: `exemptRequirement(ctx, { relationshipId, requirementKey, purpose,
 *   reason, followUpBy })` removes one finding for one purpose until `liftExemption`; the follow-up
 *   date raises the due work `people.exemptionFollowUp`, which gives HR a Task to review it.
 *   `exemptionsOf` lists the ones in force.
 * - Registered: the confirmation check (confirming a relationship uses the same requirement set and
 *   is refused by a `block` finding), the worklist "incomplete records", the record badge, and the
 *   Task for HR when a relationship is left without a manager.
 *
 * Hidden: that completeness and command validation share one requirement set; field presence; how
 * a pack without the port is reported. Never exposed: a stored completeness score.
 */
export { CONFIRMATION, completeness, completenessOf, teamCompleteness } from './completeness';
export type { ExemptionEntry, PersonCompletenessView, RelationshipCompleteness, TeamFlag } from './completeness';
export { EXEMPTION_FOLLOW_UP_TEMPLATE, exemptionFollowUpWork, exemptionsOf, exemptRequirement, liftExemption, requirementExemptionKind } from './exemptions';
export type { ExemptRequirementInput, LiftExemptionInput, RequirementExemption } from './exemptions';
export { INCOMPLETE_RECORDS } from './list';
export { MANAGER_MISSING_TEMPLATE } from './manager-missing';
export { registerRequirementsCompleteness } from './registration';
export * as completenessInputs from './inputs';
