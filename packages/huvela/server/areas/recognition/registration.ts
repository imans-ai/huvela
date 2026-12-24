/**
 * What the `recognition` area registers at boot, called from its composition file: the subject
 * kinds, the notification types, the removed-text clock, the Inbox source of publication
 * questions, its Host Permissions as capabilities with no derived reach (visibility is the
 * publication rule's, never a population), and how Person ids move when two Persons are merged.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { registerCapability } from '../../kernel/access';
import type { CommandContext } from '../../kernel/http';
import { type Id, subjectKinds } from '../../kernel/ids';
import { registerInboxSource } from '../../kernel/inbox';
import { registerNotificationType } from '../../kernel/notifications';
import { type MergeRepoint, registerMergeRepoint } from '../../kernel/people-port';
import { registerItemClock } from '../../kernel/privacy';
import { publicationQuestions } from './inbox';
import {
  RECOGNITION_CONFIGURE, RECOGNITION_MODERATE, RECOGNITION_USE, recognitionKind, recognitionPreferenceKind, recognitionReportKind, recognitionSettingsKind,
} from './kinds';
import { recognitionPreference, recognitionRecipient, recognitionRecognition, recognitionReport } from './schema';
import { hiddenType, receivedType, removedTextClock } from './signals';

async function repoint(ctx: CommandContext, input: { readonly from: Id; readonly to: Id }): Promise<void> {
  const organization = ctx.organization.id;
  await ctx.tx.update(recognitionRecognition).set({ authorPersonId: input.to })
    .where(and(eq(recognitionRecognition.organizationId, organization), eq(recognitionRecognition.authorPersonId, input.from)));
  // A Recognition naming both Persons keeps the survivor's part.
  const survivor = ctx.tx.select({ id: recognitionRecipient.recognitionId }).from(recognitionRecipient)
    .where(and(eq(recognitionRecipient.organizationId, organization), eq(recognitionRecipient.personId, input.to)));
  await ctx.tx.delete(recognitionRecipient)
    .where(and(eq(recognitionRecipient.organizationId, organization), eq(recognitionRecipient.personId, input.from), inArray(recognitionRecipient.recognitionId, survivor)));
  await ctx.tx.update(recognitionRecipient).set({ personId: input.to })
    .where(and(eq(recognitionRecipient.organizationId, organization), eq(recognitionRecipient.personId, input.from)));
  await ctx.tx.update(recognitionReport).set({ reporterPersonId: input.to })
    .where(and(eq(recognitionReport.organizationId, organization), eq(recognitionReport.reporterPersonId, input.from)));
  // The survivor's own preferences win; the absorbed Person's apply only when the survivor chose none.
  const [kept] = await ctx.tx.select({ id: recognitionPreference.id }).from(recognitionPreference)
    .where(and(eq(recognitionPreference.organizationId, organization), eq(recognitionPreference.personId, input.to)));
  if (kept) {
    await ctx.tx.delete(recognitionPreference).where(and(eq(recognitionPreference.organizationId, organization), eq(recognitionPreference.personId, input.from)));
  }
  else {
    await ctx.tx.update(recognitionPreference).set({ personId: input.to })
      .where(and(eq(recognitionPreference.organizationId, organization), eq(recognitionPreference.personId, input.from)));
  }
}

const mergeRepoint: MergeRepoint = {
  module: 'recognition',
  moves: [recognitionRecognition.authorPersonId, recognitionRecipient.personId, recognitionReport.reporterPersonId, recognitionPreference.personId],
  repoint,
};

export function registerRecognition(): void {
  for (const kind of [recognitionKind, recognitionReportKind, recognitionPreferenceKind, recognitionSettingsKind]) subjectKinds.register(kind, 'recognition');
  registerNotificationType(receivedType);
  registerNotificationType(hiddenType);
  registerItemClock(removedTextClock);
  registerInboxSource(publicationQuestions);
  registerCapability(RECOGNITION_USE, { owner: 'recognition', self: 'none', manager: 'none' });
  registerCapability(RECOGNITION_MODERATE, { owner: 'recognition', self: 'none', manager: 'none' });
  registerCapability(RECOGNITION_CONFIGURE, { owner: 'recognition', self: 'none', manager: 'none' });
  registerMergeRepoint(mergeRepoint);
}
