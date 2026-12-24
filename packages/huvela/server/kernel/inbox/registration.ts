/**
 * What the Inbox registers at boot, called from its composition file: its Home card, a doorway to
 * the Inbox for every viewer with `huvela.self.use` while something waits for them (hidden when
 * nothing does), with the counts and the first items;
 * its own acknowledgement source with the subject kind of its rows; and how the Person ids it stores
 * move when two Persons are merged.
 */
import { and, eq } from 'drizzle-orm';
import type { CommandContext } from '../http';
import { type Id, subjectKinds } from '../ids';
import { defineHomeCard, registerHomeCard } from '../nav';
import { type MergeRepoint, registerMergeRepoint } from '../people-port';
import { acknowledgementKind, acknowledgementSource } from './acknowledgements';
import { homeCardData, inboxCount } from './reads';
import { inboxAcknowledgement } from './schema';
import { registerInboxSource } from './sources';

/** How many items the Home card lists; the rest are on the Inbox page. */
const CARD_ITEMS = 3;

export const inboxCard = defineHomeCard({
  id: 'inbox.pending',
  order: 10,
  permission: 'huvela.self.use',
  visible: async ctx => (await inboxCount(ctx, {})).total > 0,
  data: ctx => homeCardData(ctx, CARD_ITEMS),
});

/**
 * Moves the merged-away Person's acknowledgements to the surviving Person. Where both were asked to
 * see the same thing, the merged-away one's item is dropped if the survivor already has one.
 */
async function repoint(ctx: CommandContext, input: { readonly from: Id; readonly to: Id }): Promise<void> {
  const organization = eq(inboxAcknowledgement.organizationId, ctx.organization.id);
  const rows = await ctx.tx.select().from(inboxAcknowledgement).where(and(organization, eq(inboxAcknowledgement.recipientPersonId, input.from)));
  for (const row of rows) {
    const [twin] = await ctx.tx.select({ id: inboxAcknowledgement.id }).from(inboxAcknowledgement).where(and(
      organization,
      eq(inboxAcknowledgement.key, row.key),
      eq(inboxAcknowledgement.subjectKind, row.subjectKind),
      eq(inboxAcknowledgement.subjectId, row.subjectId),
      eq(inboxAcknowledgement.recipientPersonId, input.to),
    ));
    if (twin) await ctx.tx.delete(inboxAcknowledgement).where(eq(inboxAcknowledgement.id, row.id));
    else await ctx.tx.update(inboxAcknowledgement).set({ recipientPersonId: input.to }).where(eq(inboxAcknowledgement.id, row.id));
  }
  await ctx.tx.update(inboxAcknowledgement).set({ personId: input.to }).where(and(organization, eq(inboxAcknowledgement.personId, input.from)));
}

const mergeRepoint: MergeRepoint = { module: 'inbox', moves: [inboxAcknowledgement.recipientPersonId, inboxAcknowledgement.personId], repoint };

export function registerInbox(): void {
  subjectKinds.register(acknowledgementKind, 'inbox');
  registerHomeCard(inboxCard);
  registerInboxSource(acknowledgementSource);
  registerMergeRepoint(mergeRepoint);
}
