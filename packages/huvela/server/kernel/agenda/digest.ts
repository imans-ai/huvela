/**
 * The handler of `agenda.digest`: each morning, for one Legal Entity, the items due soon or overdue
 * are gathered as on a read; each responsible person reached in Huvela gets one notification with
 * their counts, and the responsible people of each overdue statutory deadline get a notice they
 * cannot mute, once per occurrence. Then the next morning is scheduled.
 *
 * The digest carries counts and dates, never an item's detail, so it applies no access of its own;
 * opening the calendar does. A run that is late collapses into one digest for today.
 */
import type { CommandContext } from '../http';
import type { Id } from '../ids';
import type { Recipient } from '../notifications';
import { getLegalEntity } from '../structure';
import { LocalDate, today } from '../time';
import { ensureDigest } from './digest-schedule';
import { DUE_SOON_DAYS, holderToken } from './domain/agenda';
import { itemId } from './kinds';
import { notifyDigest, notifyStatutoryOverdue } from './notices';
import { gather } from './read';
import { recipientsOf } from './responsibility';

/** How far back an overdue item still counts in a digest. */
const LOOK_BACK_MONTHS = 3;

const recipientKey = (recipient: Recipient) => ('personId' in recipient ? `p:${recipient.personId}` : `u:${recipient.userId}`);

export async function runDigest(ctx: CommandContext, payload: { legalEntityId: Id }): Promise<void> {
  const entity = await getLegalEntity(ctx, { id: payload.legalEntityId });
  if (!entity.active) return;
  const day = today(ctx.clock, entity.timeZone);
  const gathered = await gather(ctx, {
    from: LocalDate.addMonths(day, -LOOK_BACK_MONTHS),
    to: LocalDate.addDays(day, DUE_SOON_DAYS),
    legalEntityIds: [entity.id],
    families: null,
  });
  const reached = new Map<string, Recipient[]>();
  const counts = new Map<string, { recipient: Recipient; dueSoon: number; overdue: number }>();
  for (const entry of gathered.items) {
    if (entry.timing !== 'due_soon' && entry.timing !== 'overdue') continue;
    const token = holderToken(entry.holder);
    let recipients = reached.get(token);
    if (!recipients) {
      recipients = await recipientsOf(ctx, entry.holder, entity.id);
      reached.set(token, recipients);
    }
    for (const recipient of recipients) {
      const key = recipientKey(recipient);
      const tally = counts.get(key) ?? { recipient, dueSoon: 0, overdue: 0 };
      if (entry.timing === 'due_soon') tally.dueSoon += 1;
      else tally.overdue += 1;
      counts.set(key, tally);
    }
    if (entry.timing === 'overdue' && entry.item.statutory) {
      await notifyStatutoryOverdue(ctx, {
        itemId: itemId(entry.item.family, entry.item.key),
        legalEntityId: entity.id,
        legalEntityName: entity.displayName,
        due: entry.item.due,
        recipients,
      });
    }
  }
  for (const tally of counts.values()) {
    await notifyDigest(ctx, { legalEntityId: entity.id, legalEntityName: entity.displayName, on: day, recipient: tally.recipient, dueSoon: tally.dueSoon, overdue: tally.overdue });
  }
  await ensureDigest(ctx, entity.id);
}
