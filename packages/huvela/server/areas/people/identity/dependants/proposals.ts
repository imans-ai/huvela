/**
 * The Request Types of the person's own proposals: a Dependant
 * and a Designation an employee proposes are decided by one holder of the HR generalist profile
 * whose Grant covers `personal_identity` for that Person, never the line manager and never the
 * requester (no sole-authority exception for a request about oneself). The route is a default an
 * Organization may publish variants of. The effect runs in the deciding transaction.
 */
import { defineRequestType } from '../../../../kernel/approvals';
import type { Id } from '../../../../kernel/ids';
import { resolveDependantProposal } from './dependants';
import { resolveDesignationProposal } from './designations';
import { DEPENDANT_PROPOSAL, DESIGNATION_PROPOSAL, dependantKind, designationKind } from './kinds';

const route = {
  stages: [{
    key: 'hr',
    label: 'huvela.people.identity_dependants.approvals.stage_hr',
    approvers: [{ kind: 'profile_holders', profile: 'hr_generalist', dataClass: 'personal_identity' }],
    quorum: { kind: 'any' },
    due: { amount: 5, unit: 'business_days' },
  }],
  fallback: { kind: 'profile_holders', profile: 'administrator' },
} as const;

const recordLink = (personId: Id | null | undefined) => (personId ? `/huvela/people/${personId}` : null);

export const dependantProposalType = defineRequestType({
  key: DEPENDANT_PROPOSAL,
  labelKey: 'huvela.people.identity_dependants.approvals.dependant_proposal',
  subjectKind: dependantKind,
  facts: {},
  defaultRoute: route,
  excludeLineManager: true,
  soleAuthority: false,
  link: subject => recordLink(subject.personId),
  async onResolved(ctx, resolution) {
    await resolveDependantProposal(ctx, { dependantId: resolution.subject.id, revision: resolution.revision, state: resolution.state });
  },
});

export const designationProposalType = defineRequestType({
  key: DESIGNATION_PROPOSAL,
  labelKey: 'huvela.people.identity_dependants.approvals.designation_proposal',
  subjectKind: designationKind,
  facts: {},
  defaultRoute: route,
  excludeLineManager: true,
  soleAuthority: false,
  link: subject => recordLink(subject.personId),
  async onResolved(ctx, resolution) {
    await resolveDesignationProposal(ctx, { designationId: resolution.subject.id, state: resolution.state });
  },
});
