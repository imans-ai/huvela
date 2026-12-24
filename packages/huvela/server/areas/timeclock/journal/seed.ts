/**
 * The batched internal seed entry of the journal: the demo's punches go through the same journal
 * append as a real punch, in instant order, so both chains are real. It is refused outside a demo
 * Organization: in production nobody punches for someone else.
 */
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { Duration } from '../../../kernel/quantities';
import { isDemoOrganization } from '../../../kernel/seeding';
import { Instant } from '../../../kernel/time';
import { relationshipsOf } from '../../people';
import { recorderKind } from '../recorders/kinds';
import { timeclockRecorder } from '../recorders/schema';
import type { Collector } from './schema';
import { journalPunch } from './punch';

export interface SeedPunch {
  readonly personId: Id;
  readonly relationshipId: Id;
  readonly punchedAt: Instant;
  readonly collector: Collector;
}

/** How long after the mark the demo says the server recorded it. */
const RECORDING_DELAY = Duration.seconds(2);

/** Journals the demo's punches, oldest first. Refused outside a demo Organization. */
export const seedDemoPunches = defineCommand('timeclock.seedDemoPunches', async (ctx, input: { punches: readonly SeedPunch[] }): Promise<{ readonly recorded: number }> => {
  if (!(await isDemoOrganization(ctx))) {
    throw new HuvelaError('domain_rule_violated', { i18nKey: 'huvela.timeclock.journal.errors.demo_only', message: 'timeclock: demo punches only in a demo Organization', details: { rule: 'demo_only' } });
  }
  const ordered = [...input.punches].sort((a, b) => Instant.compare(a.punchedAt, b.punchedAt));
  const relationships = new Map<Id, Awaited<ReturnType<typeof relationshipsOf>>[number]>();
  /** Per Recorder: its Legal Entity and the sequence it had before the batch. */
  let recorded = 0;
  const last = new Map<Id, number>();
  const recorders = new Map<Id, { legalEntityId: Id; before: number | null }>();
  for (const punch of ordered) {
    let relationship = relationships.get(punch.relationshipId);
    if (!relationship) {
      relationship = (await relationshipsOf(ctx, { personId: punch.personId })).find(item => item.id === punch.relationshipId);
      if (!relationship) continue;
      relationships.set(punch.relationshipId, relationship);
    }
    const row = await journalPunch(ctx, {
      personId: punch.personId,
      relationship,
      punchedAt: punch.punchedAt,
      recordedAt: Instant.plus(punch.punchedAt, RECORDING_DELAY),
      collector: punch.collector,
      idempotencyKey: null,
      declaredDirection: null,
      position: null,
      deviceClock: null,
      deviceZone: null,
    });
    recorded += 1;
    const known = recorders.get(row.recorderId);
    recorders.set(row.recorderId, { legalEntityId: row.legalEntityId, before: known ? known.before : row.sequence - 1 });
    last.set(row.recorderId, row.sequence);
  }
  // One event per Recorder for the whole batch: the demo's marks are the story's past, not a user's taps.
  for (const [recorderId, { legalEntityId, before }] of recorders) {
    await recordAuditEvent(ctx, {
      action: 'timeclock.demo_punches.seeded',
      subject: { kind: recorderKind, id: recorderId, legalEntityId },
      changes: [{ table: timeclockRecorder, id: recorderId, fields: [{ column: timeclockRecorder.lastSequence, from: before, to: last.get(recorderId) ?? before }] }],
    });
  }
  return { recorded };
});
