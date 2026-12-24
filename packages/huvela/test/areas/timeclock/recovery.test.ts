import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { recordPunch, recoverSequence, verifyJournal } from '../../../server/areas/timeclock';
import { timeclockRecorder } from '../../../server/areas/timeclock/recorders/schema';
import { expectAuditEvent } from '../../support';
import { administrator, brazilianEntity, hire, worker } from './world';

it('uses a separate contingency journal and never reissues an unavailable number', async () => {
  const t = await administrator();
  const w = await worker(t, await hire(t, { legalEntityId: await brazilianEntity(t) }));
  const tap = (key: string) => recordPunch(w.ctx, { collector: 'web', idempotencyKey: `restore-${key}` });
  const first = (await tap('first')).receipt;
  const recorderId = first.recorder.id;
  await t.db.update(timeclockRecorder).set({ highWaterMark: 5 }).where(eq(timeclockRecorder.id, recorderId));
  expect(await verifyJournal(t.ctx, { recorderId })).toMatchObject({ valid: false, sequence: 2, problem: 'gap' });
  const contingency = (await tap('during')).receipt;
  expect(contingency.recorder.id).not.toBe(recorderId);
  expect(contingency.draft).toBe(true);
  await expect(recoverSequence(w.ctx, { recorderId, reason: 'Restored backup' })).rejects.toMatchObject({ code: 'no_permission' });
  const recovered = await expectAuditEvent(t, { action: 'timeclock.sequence.recovered' }, () =>
    recoverSequence(t.ctx, { recorderId, reason: 'Restored backup' }));
  expect(recovered).toMatchObject({ from: 2, to: 5, sequence: 6 });
  expect((await tap('after')).receipt).toMatchObject({ recorder: { id: recorderId }, sequence: 7 });
  expect(await verifyJournal(t.ctx, { recorderId })).toMatchObject({ valid: true });
});
