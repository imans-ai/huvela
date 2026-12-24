/**
 * Keeps a Legal Entity's daily digest on the scheduler: the next morning at seven in its zone, one
 * row per Legal Entity (the same key again moves it). Called when a responsibility or an
 * Organization item is saved and by the digest itself after it runs, so the chain starts as soon as
 * the agenda has someone to tell.
 */
import type { CommandContext } from '../http';
import type { Id } from '../ids';
import { schedule } from '../scheduler';
import { getLegalEntity } from '../structure';
import { LocalDate, LocalTime, today } from '../time';
import { agendaDigestKind } from './kinds';
import { digestWork } from './work';

/** The hour the digest runs at, in the Legal Entity's zone. */
const DIGEST_TIME = LocalTime.of(7, 0);

export async function ensureDigest(ctx: CommandContext, legalEntityId: Id): Promise<void> {
  const entity = await getLegalEntity(ctx, { id: legalEntityId });
  const tomorrow = LocalDate.addDays(today(ctx.clock, entity.timeZone), 1);
  await schedule(ctx, digestWork, {
    subject: { kind: agendaDigestKind, id: entity.id },
    key: `digest:${entity.id}`,
    due: { date: tomorrow, time: DIGEST_TIME, timeZone: entity.timeZone },
    payload: { legalEntityId: entity.id },
  });
}
