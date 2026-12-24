/**
 * Composition registration of operation group `candidacies` of the `recruiting` area, with the
 * talent and messages groups it serves: their subject kinds, capabilities and the hiring team's
 * Involvement Rule over Candidacies (`registerCandidacies`), and the people area's registries
 * recruiting fills (ADR 0071):
 *
 * - the Person Source `recruiting.candidate` under `huvela.recruiting.manage`, writing the personal
 *   e-mail and phone;
 * - the reach source `recruiting.candidacy`, one row per Candidacy of an ordinary Opening;
 * - the derived role `candidate`, the merge's re-pointing and the Person Record tab "Selection
 *   history";
 * - the candidates' contacts, read from the people area's contact group for recruiters only;
 * - the Notification type of the daily digest of the service clocks.
 *
 * Run at boot by `server/composition/recruiting.ts`, in the group order.
 */
import { readRehireAdvice } from '../../areas/journeys';
import { registerPersonSource } from '../../areas/people';
import { contactSignalSources, registerPersonReach, registerRecordTabRule, registerRoleContributor } from '../../areas/people/ports';
import {
  CANDIDACY_REACH, CANDIDATE_SOURCE, RECRUITING_MANAGE, candidacyReachSource, candidacyTeamRule, candidateHolders, dailyDigestType, registerCandidacies, repointCandidates,
  selectionHistoryTab,
} from '../../areas/recruiting';
import { type CandidateContacts, registerCandidateContacts, registerRehireAdvice } from '../../areas/recruiting/ports';
import { registerInvolvementRule } from '../../kernel/access';
import type { Id } from '../../kernel/ids';
import { registerNotificationType } from '../../kernel/notifications';
import { registerMergeRepoint } from '../../kernel/people-port';

export function register(): void {
  registerCandidacies();
  registerRehireAdvice(readRehireAdvice);
  registerInvolvementRule(candidacyTeamRule);
  registerNotificationType(dailyDigestType);
  registerPersonSource({ id: CANDIDATE_SOURCE, capability: RECRUITING_MANAGE, groups: ['personal_email', 'personal_phone'] });
  registerPersonReach({ id: CANDIDACY_REACH, via: CANDIDACY_REACH, source: candidacyReachSource });
  registerRoleContributor({ id: 'recruiting.candidacies', role: 'candidate', holders: candidateHolders });
  registerRecordTabRule(selectionHistoryTab);
  registerMergeRepoint({ module: 'recruiting', repoint: repointCandidates });
  registerCandidateContacts({
    async contactsOf(ctx, personIds) {
      const out = new Map<Id, CandidateContacts>();
      for (const source of contactSignalSources()) {
        for (const [personId, found] of await source.contactsOf(ctx, personIds)) {
          const known = out.get(personId) ?? { emails: [], phones: [] };
          out.set(personId, { emails: [...new Set([...known.emails, ...found.emails])], phones: [...new Set([...known.phones, ...found.phones])] });
        }
      }
      return out;
    },
  });
}
