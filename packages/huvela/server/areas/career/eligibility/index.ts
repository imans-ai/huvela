/**
 * Operation group `eligibility` of the `career` area, server side: its commands and queries,
 * re-exported by the area's entry point (`server/areas/career/index.ts`), which lists one line per
 * group.
 */
export { eligibilityRulesInput } from './domain/rules';
export { eligibilityExceptionKind, eligibilityExceptionType, eligibilityRules, eligibilityRulesKind, internalEligibility, requestEligibilityException, requestEligibilityExceptionInput, saveEligibilityRules } from './eligibility';
