import { consentExpired, consentWithdrawn, recordConsent, registerConsentPurpose, registerSubjectLocator, withdrawConsent } from '../../areas/governance';
import { registerPersonReach, registerRoleContributor } from '../../areas/people/ports';
import { POOL_PURPOSE, POOL_REACH, RECRUITING_MANAGE, TALENT_SEARCH, contactSuppressionKind, locateTalent, onPoolConsentEnded, onPoolDeadline, onProspectDeadline, poolCandidateHolders, poolDeadline, poolMembershipKind, poolReachSource, prospectDeadline, prospectKind } from '../../areas/recruiting';
import { registerPoolConsentPort } from '../../areas/recruiting/ports';
import { registerCapability } from '../../kernel/access';
import { registerPortImplementation } from '../../kernel/country';
import { subjectKinds } from '../../kernel/ids';
import { subscribe } from '../../kernel/outbox';
import { registerWorkHandler } from '../../kernel/scheduler';
import { brTalentPeriods } from '../../packs/br/recruiting/talent-periods';
import { genericTalentPeriods } from '../../packs/generic/recruiting/talent-periods';

export function register(): void {
  for (const kind of [poolMembershipKind, prospectKind, contactSuppressionKind]) subjectKinds.register(kind, 'recruiting');
  registerCapability(TALENT_SEARCH, { owner: 'recruiting', self: 'none', manager: 'none', travelsVia: [POOL_REACH] });
  registerPortImplementation(brTalentPeriods, genericTalentPeriods);
  registerConsentPurpose({ code: POOL_PURPOSE, owner: 'recruiting', capability: RECRUITING_MANAGE, labelKey: 'huvela.recruiting.talent.pool_consent' });
  registerPoolConsentPort({
    record: (ctx, input) => recordConsent(ctx, { ...input, purpose: POOL_PURPOSE, means: 'recorded_by_staff' }),
    async withdraw(ctx, input, version) {
      await withdrawConsent(ctx, input, { expectedVersion: version });
    },
  });
  registerSubjectLocator({ id: POOL_PURPOSE, locate: locateTalent });
  registerPersonReach({ id: POOL_REACH, via: POOL_REACH, source: poolReachSource });
  registerRoleContributor({ id: POOL_PURPOSE, role: 'candidate', holders: (ctx, input) => poolCandidateHolders(ctx, input.personIds) });
  registerWorkHandler(poolDeadline, onPoolDeadline);
  registerWorkHandler(prospectDeadline, onProspectDeadline);
  subscribe(consentExpired, { name: 'recruiting.poolExpired', handle: (ctx, event) => onPoolConsentEnded(ctx, event.data, 'expired', event.occurredAt) });
  subscribe(consentWithdrawn, { name: 'recruiting.poolWithdrawn', handle: (ctx, event) => onPoolConsentEnded(ctx, event.data, 'withdrawn', event.occurredAt) });
}
