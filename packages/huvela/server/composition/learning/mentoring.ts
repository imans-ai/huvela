/**
 * Composition registration of operation group `mentoring` of the `learning` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/learning.ts`, in the group order.
 */
import { mentoringCapability, mentoringKind, mentoringMembers, mentoringProgrammeKind, mentoringRetention } from '../../areas/learning';
import { registerMentoringSeries } from '../../areas/learning/ports';
import { endMentorSeries, openMentorSeries } from '../../areas/performance';
import { registerInvolvementRule } from '../../kernel/access';
import { subjectKinds } from '../../kernel/ids';
import { registerItemClock } from '../../kernel/privacy';

export function register(): void {
  registerMentoringSeries({
    async open(ctx, { mentor, mentee, pairId }) {
      return (await openMentorSeries(ctx, { mentorPersonId: mentor, menteePersonId: mentee, programmeRef: pairId })).seriesId;
    },
    async end(ctx, { seriesId }) {
      await endMentorSeries(ctx, { seriesId, reason: 'The Mentoring Relationship closed' });
    },
  });
  subjectKinds.register(mentoringKind, 'learning');
  subjectKinds.register(mentoringProgrammeKind, 'learning');
  registerItemClock(mentoringRetention);
  registerInvolvementRule({ id: 'learning.mentoring_participant', subjectKind: mentoringKind, capabilities: [mentoringCapability],
    roles: { participant: ['development'], programme_owner: ['development'] }, members: mentoringMembers });
}
