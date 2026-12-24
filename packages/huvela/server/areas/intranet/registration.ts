import { and, eq, gt } from 'drizzle-orm';
import { HuvelaError } from '../../kernel/errors';
import { columnMergeRepoint, type MergeRepoint, registerMergeRepoint } from '../../kernel/people-port';
import { intranetPoll, intranetPollVote } from './interactions/poll-schema';
import {
  intranetEventOrganiser, intranetEventResponse, intranetLibraryItem, intranetRepresentativeAppointment,
  intranetSpaceLevel, intranetSpaceMembership, intranetSpaceRequest, intranetSpaceRole,
} from './schema';

const participation = columnMergeRepoint({
  module: 'intranet-participation',
  moves: [
    intranetEventOrganiser.personId, intranetEventResponse.personId, intranetLibraryItem.stewardPersonId,
    intranetRepresentativeAppointment.personId, intranetSpaceLevel.personId, intranetSpaceMembership.personId,
    intranetSpaceRequest.personId, intranetSpaceRole.personId,
  ],
  keeps: [intranetPollVote.personId],
});

const mergeRepoint: MergeRepoint = {
  ...participation,
  async repoint(ctx, input) {
    // Ballots stay as cast. Until the poll closes, moving the Person would let them vote again.
    const [openVote] = await ctx.tx.select({ id: intranetPollVote.id }).from(intranetPollVote)
      .innerJoin(intranetPoll, and(eq(intranetPoll.organizationId, intranetPollVote.organizationId), eq(intranetPoll.id, intranetPollVote.pollId)))
      .where(and(eq(intranetPollVote.organizationId, ctx.organization.id), eq(intranetPollVote.personId, input.from), gt(intranetPoll.closesAt, ctx.clock.now())))
      .limit(1);
    if (openVote) throw new HuvelaError('domain_rule_violated', {
      message: 'The absorbed Person has a ballot in an open poll',
      details: { rule: 'merge_open_poll_vote' },
    });
    await participation.repoint(ctx, input);
  },
};

export function registerIntranetMerge(): void {
  registerMergeRepoint(mergeRepoint);
}
