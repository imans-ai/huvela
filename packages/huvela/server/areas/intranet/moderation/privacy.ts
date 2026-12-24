/**
 * Processing Registry declarations of operation group `moderation` of the `intranet` area. Spread
 * into the area's `privacy.ts`.
 *
 * - `intranet.moderation`: Content Reports, moderation cases and decisions, appeals, hand-overs to
 *   the ethics channel and Publishing Restrictions; class `intranet_activity`; basis legitimate
 *   interest and the exercise of rights, pending validation. Each case ends on its own day through
 *   its item clock: 12 months after a dismissal, 2 years after an upheld removal, 5 years when it
 *   was appealed, led to a restriction or was handed to the ethics channel. The export returns the
 *   reports the person made, the decisions and appeals on their own content and the restrictions on
 *   them, never who reported them. The erase handler removes the notes the person wrote in reports
 *   and appeals and ends their restrictions; the facts of a decision stay, restricted, until the
 *   case's clock.
 *
 * Who reported something is shown to the moderators deciding it and to nobody else: not to the
 * author, not in an audit event, not in an export of someone else.
 */
import { and, eq } from 'drizzle-orm';
import type { ErasureScope, ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { MODERATION_ACTIVITY } from './kinds';
import { intranetContentReport, intranetEthicsHandover, intranetModerationAccess, intranetModerationCase, intranetModerationDecision, intranetPublishingRestriction } from './schema';

async function exportOwn(ctx: OperationContext, personId: Id) {
  const org = ctx.organization.id;
  const reports = await ctx.tx.select({ caseId: intranetContentReport.caseId, reason: intranetContentReport.reason, note: intranetContentReport.note, reportedAt: intranetContentReport.reportedAt })
    .from(intranetContentReport).where(and(eq(intranetContentReport.organizationId, org), eq(intranetContentReport.reporterPersonId, personId)));
  const restrictions = await ctx.tx.select({
    spaceId: intranetPublishingRestriction.spaceId,
    reason: intranetPublishingRestriction.reason,
    note: intranetPublishingRestriction.note,
    startsAt: intranetPublishingRestriction.startsAt,
    endsAt: intranetPublishingRestriction.endsAt,
    state: intranetPublishingRestriction.state,
  }).from(intranetPublishingRestriction).where(and(eq(intranetPublishingRestriction.organizationId, org), eq(intranetPublishingRestriction.personId, personId)));
  return { reports, restrictions };
}

async function eraseOwn(ctx: OperationContext, personId: Id, _scope: ErasureScope) {
  const org = ctx.organization.id;
  await ctx.tx.update(intranetContentReport).set({ note: null })
    .where(and(eq(intranetContentReport.organizationId, org), eq(intranetContentReport.reporterPersonId, personId)));
  await ctx.tx.update(intranetPublishingRestriction).set({ note: null, state: 'ended', endedAt: ctx.clock.now() })
    .where(and(eq(intranetPublishingRestriction.organizationId, org), eq(intranetPublishingRestriction.personId, personId)));
}

export const privacy = [
  {
    activity: 'intranet.moderation_access',
    purposeKey: 'huvela.intranet.communities.privacy_access',
    dataClasses: ['intranet_activity'],
    tables: [intranetModerationAccess],
    legalBasis: 'exercise_of_rights',
    retention: 'intranet.moderation_access',
  },
  {
    activity: MODERATION_ACTIVITY,
    purposeKey: 'huvela.intranet.moderation.privacy.moderation',
    dataClasses: ['intranet_activity'],
    tables: [intranetModerationCase, intranetContentReport, intranetModerationDecision, intranetEthicsHandover, intranetPublishingRestriction],
    legalBasis: 'legitimate_interest',
    retention: MODERATION_ACTIVITY,
    async export(ctx: OperationContext, personId: Id) {
      return exportOwn(ctx, personId);
    },
    async erase(ctx: OperationContext, personId: Id, scope: ErasureScope) {
      await eraseOwn(ctx, personId, scope);
    },
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
