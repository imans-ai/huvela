/**
 * What the Read Confirmation registers at boot, called from its composition file: the subject
 * kinds, the notification types, the due work, the Inbox source of Read Confirmation Requests,
 * how the derived rules reach its capabilities, and the opening of an announcement as an
 * Unattributed Source.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { linkedPersonOf, registerCapability } from '../../../kernel/access';
import { registerUnattributedSource } from '../../../kernel/audit';
import type { OperationContext } from '../../../kernel/http';
import { subjectKinds } from '../../../kernel/ids';
import { type InboxSource, registerInboxSource } from '../../../kernel/inbox';
import { registerNotificationType } from '../../../kernel/notifications';
import { registerWorkHandler } from '../../../kernel/scheduler';
import { variantsOf } from '../publications/content';
import { pickVariant } from '../publications/domain/model';
import { INTRANET_VIEW, intranetToday } from '../publications/kinds';
import { intranetPublicationVersion } from '../publications/schema';
import { onCheckpointDue } from './checkpoints';
import {
  INTRANET_ALERT, INTRANET_ATTEST, INTRANET_CONFIGURE, INTRANET_READERSHIP_VIEW, READ_CONFIRMATIONS_SOURCE, attestationKind, attestationSessionKind,
  followUpSettingKind, noticedPage, readConfirmationRequestKind,
} from './kinds';
import { pendingOf } from './mine';
import { openAnnouncement } from './reading';
import { onPurgeDue, onReminderDue, pausedAmong, reconcileAudited } from './requests';
import { asksMany } from './settings';
import { intranetReadConfirmationRequest } from './schema';
import {
  attestationRecordedType, confirmationReminderType, confirmationReminderWork, confirmationRequestedQuietType, confirmationRequestedType, openPurgeWork,
  readershipCheckpointWork, reconcileWork, safetyAlertType,
} from './signals';

/** The reader's pending requests as Inbox items, with the titles in the reader's language. */
async function inboxItems(ctx: OperationContext) {
  const personId = await linkedPersonOf(ctx);
  const pending = await pendingOf(ctx, personId);
  if (pending.length === 0) return [];
  const requests = await ctx.tx.select({ id: intranetReadConfirmationRequest.id, versionId: intranetReadConfirmationRequest.versionId, relationshipId: intranetReadConfirmationRequest.relationshipId, personId: intranetReadConfirmationRequest.personId })
    .from(intranetReadConfirmationRequest)
    .where(and(eq(intranetReadConfirmationRequest.organizationId, ctx.organization.id), inArray(intranetReadConfirmationRequest.id, pending.map(item => item.requestId))));
  const versionIds = requests.map(request => request.versionId);
  const versions = await ctx.tx.select().from(intranetPublicationVersion)
    .where(and(eq(intranetPublicationVersion.organizationId, ctx.organization.id), inArray(intranetPublicationVersion.id, versionIds)));
  const variants = await variantsOf(ctx, versionIds);
  const today = intranetToday(ctx);
  const paused = await pausedAmong(ctx, requests, today);
  const asks = await asksMany(ctx, pending.map(item => item.publicationId));
  return pending.map((item) => {
    const request = requests.find(entry => entry.id === item.requestId);
    const version = versions.find(entry => entry.id === request?.versionId);
    const title = version ? pickVariant(variants.get(version.id) ?? [], { locale: null, authoritative: version.authoritativeLocale })?.variant.title ?? '' : '';
    return {
      id: item.requestId,
      title,
      since: item.since,
      dueOn: item.dueOn,
      // Not overdue while away and for two business days after the return.
      overdue: item.dueOn < today && !(request && paused.has(request.personId)),
      link: noticedPage(item.publicationId),
      detail: { publicationId: item.publicationId, notice: item.shared ? 'opened_and_confirmed' : 'confirmed_only', policyLinked: (asks.get(item.publicationId)?.policyId ?? null) !== null },
    };
  });
}

const readConfirmationsSource: InboxSource = {
  key: READ_CONFIRMATIONS_SOURCE,
  kind: 'work',
  permission: INTRANET_VIEW,
  pending: async ctx => inboxItems(ctx),
  count: async (ctx) => {
    const items = await inboxItems(ctx);
    return { total: items.length, overdue: items.filter(item => item.overdue).length };
  },
};

export function registerAnnouncements(): void {
  subjectKinds.register(readConfirmationRequestKind, 'intranet');
  subjectKinds.register(attestationSessionKind, 'intranet');
  subjectKinds.register(attestationKind, 'intranet');
  subjectKinds.register(followUpSettingKind, 'intranet');
  registerNotificationType(confirmationRequestedType);
  registerNotificationType(confirmationRequestedQuietType);
  registerNotificationType(confirmationReminderType);
  registerNotificationType(attestationRecordedType);
  registerNotificationType(safetyAlertType);
  registerWorkHandler(confirmationReminderWork, async (ctx, work) => onReminderDue(ctx, work.payload));
  registerWorkHandler(readershipCheckpointWork, async (ctx, work) => onCheckpointDue(ctx, work.payload));
  registerWorkHandler(openPurgeWork, async (ctx, work) => onPurgeDue(ctx, work.payload.publicationId));
  registerWorkHandler(reconcileWork, async (ctx, work) => reconcileAudited(ctx, work.payload.personId));
  registerInboxSource(readConfirmationsSource);
  // Opening names nobody in the audit trail: a person's opening is a date kept for them alone.
  registerUnattributedSource(openAnnouncement);
  // The Follow-up List is a fixed projection, never reached by a derived rule; attestation names
  // people the operation checks itself (current direct reports, or the Grant population).
  registerCapability(INTRANET_ATTEST, { owner: 'intranet', self: 'none', manager: 'none' });
  registerCapability(INTRANET_READERSHIP_VIEW, { owner: 'intranet', self: 'none', manager: 'none' });
  registerCapability(INTRANET_CONFIGURE, { owner: 'intranet', self: 'none', manager: 'none' });
  registerCapability(INTRANET_ALERT, { owner: 'intranet', self: 'none', manager: 'none' });
}
