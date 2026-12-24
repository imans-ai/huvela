import { describe, expect, it } from 'vitest';
import { acknowledgeKioskStatement, bindKiosk, journal, kioskLastMarks, kioskStatement, punchAtKiosk, recordPunch, verifyJournal } from '../../../server/areas/timeclock';
import { sheetClosed, timeSheetKind } from '../../../server/areas/worktime';
import { defaults as worktimeDefaults } from '../../../server/areas/worktime/defaults';
import { defaults as timeclockDefaults } from '../../../server/areas/timeclock/defaults';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { defaults as documentDefaults } from '../../../server/kernel/documents/defaults';
import lastMarksRoute from '../../../server/api/huvela/ui/timeclock/kiosk/last-marks.post';
import statementRoute from '../../../server/api/huvela/ui/timeclock/kiosk/statement.post';
import { requestAcceptanceFor, storeDocumentFor } from '../../../server/kernel/documents';
import { enrolDevice, issuePinCode, registerWorkerDirectory, revokeDevice, setPin } from '../../../server/kernel/devices';
import { defineCommand } from '../../../server/kernel/http';
import { newId } from '../../../server/kernel/ids';
import { drainOutbox, publish } from '../../../server/kernel/outbox';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { createTestContext, expectAuditEvent, grantFor } from '../../support';
import { type Hired, administrator, brazilianEntity, hire, worker } from './world';

const issueStatement = defineCommand('test.issueKioskStatement', async (ctx, worker: Hired) => {
  const sheetId = newId();
  const subject = { kind: timeSheetKind, id: sheetId };
  const document = await storeDocumentFor(ctx, {
    type: 'time_statement', relationshipId: worker.relationshipId, subject, dataClass: 'time', title: 'Espelho de ponto',
    file: { name: 'statement.html', bytes: new TextEncoder().encode('<p>Espelho de ponto</p>'), generated: 'text/html' },
  });
  const request = await requestAcceptanceFor(ctx, { documentId: document.id, personId: worker.personId, relationshipId: worker.relationshipId, level: 'acknowledgement', subject });
  await publish(ctx, sheetClosed, { subject, legalEntityId: worker.legalEntityId, data: { sheetId, periodId: newId(), relationshipId: worker.relationshipId, sheetVersion: 1, final: false } });
  return request;
});

async function kioskWorld() {
  const t = await administrator();
  const entity = await brazilianEntity(t);
  const ana = await hire(t, { legalEntityId: entity });
  const other = await hire(t, { legalEntityId: entity });
  const session = await worker(t, ana);
  const earlier = await recordPunch(session.ctx, { collector: 'web', idempotencyKey: 'browser-ana' });
  await recordPunch((await worker(t, other)).ctx, { collector: 'web', idempotencyKey: 'browser-other' });
  const issued = await enrolDevice(t.ctx, { name: 'Portaria', kind: 'kiosk', establishmentId: ana.establishmentId, capabilities: ['timeclock.punch'] });
  const kiosk = await t.asMachine({ id: `device:${issued.device.id}`, label: 'Portaria' });
  const undo = registerWorkerDirectory({ find: async (_ctx, { identifier }) => identifier === 'A0042' ? ana : null });
  const credentials = { code: 'A0042', pin: '480715' };
  try {
    await grantFor(t, t, { capabilities: ['huvela.devices.manage'], dataClasses: ['directory'] });
    const oneTime = await issuePinCode(t.ctx, { personId: ana.personId });
    expect((await setPin(kiosk.ctx, { ...credentials, oneTimeCode: oneTime.code })).outcome).toBe('identified');
    const binding = await bindKiosk(t.ctx, { deviceId: issued.device.id });
    return { t, session, issued, kiosk, credentials, binding, earlier, ana, other, undo };
  }
  catch (error) {
    undo();
    throw error;
  }
}

describe('the timeclock kiosk', () => {
  it('shows only the identified worker’s pending Time Statement and acknowledges it with kiosk_pin', async () => {
    const w = await kioskWorld();
    const undoAccess = registerDefaults('access', accessDefaults);
    const undoDocuments = registerDefaults('documents', documentDefaults);
    const undoTimeclock = registerDefaults('timeclock', timeclockDefaults);
    const undoWorktime = registerDefaults('worktime', worktimeDefaults);
    try {
      await ensureDefaults(w.t.ctx);
      const other = await issueStatement(w.t.ctx, w.other);
      const own = await issueStatement(w.t.ctx, w.ana);
      await drainOutbox(w.t.ctx);
      const shown = await kioskStatement(w.kiosk.ctx, w.credentials);
      if (shown.outcome !== 'identified' || !shown.statement) throw new Error('Expected the pending Time Statement');
      expect(shown.statement).toMatchObject({ request: { id: own.id }, content: { kind: 'html' } });
      const input = { ...w.credentials, version: own.version, contentHash: shown.statement.contentHash, confirmed: true };
      await expect(acknowledgeKioskStatement(w.kiosk.ctx, { ...input, requestId: other.id })).rejects.toMatchObject({ code: 'not_found' });
      await expect(acknowledgeKioskStatement(w.kiosk.ctx, { ...input, requestId: own.id, version: own.version + 1 })).rejects.toMatchObject({ code: 'version_conflict' });
      expect(await acknowledgeKioskStatement(w.kiosk.ctx, { ...input, requestId: own.id })).toMatchObject({
        outcome: 'accepted', request: { acceptance: { authenticationMethod: 'kiosk_pin', deviceId: w.issued.device.id } },
      });
      expect(await kioskStatement(w.kiosk.ctx, w.credentials)).toMatchObject({ outcome: 'identified', statement: null });
    }
    finally {
      undoWorktime();
      undoTimeclock();
      undoDocuments();
      undoAccess();
      w.undo();
    }
  });
  it('records and safely retries a mark for the identified worker, and shows only that worker’s marks', async () => {
    const w = await kioskWorld();
    try {
      const input = { ...w.credentials, idempotencyKey: 'kiosk-first-tap' };
      await expect(punchAtKiosk(w.session.ctx, input)).rejects.toMatchObject({ code: 'no_permission' });
      const result = await expectAuditEvent(w.t, { action: 'timeclock.punch.recorded' }, () => punchAtKiosk(w.kiosk.ctx, input));
      expect(result).toMatchObject({ outcome: 'punched', receipt: { collector: 'kiosk', recorder: { id: w.binding.recorderId } } });
      expect(await punchAtKiosk(w.kiosk.ctx, input)).toMatchObject({ outcome: 'punched', replayed: true });
      const marks = await kioskLastMarks(w.kiosk.ctx, w.credentials);
      expect(marks).toMatchObject({ outcome: 'identified', marks: expect.arrayContaining([expect.objectContaining({ journalId: w.earlier.receipt.journalId })]) });
      if (marks.outcome === 'identified') expect(marks.marks).toHaveLength(2);
    }
    finally {
      w.undo();
    }
  });

  it('reports a locked PIN without returning personal records, and journals revocation once', async () => {
    const w = await kioskWorld();
    try {
      for (let attempt = 0; attempt < 5; attempt++) {
        expect(await kioskLastMarks(w.kiosk.ctx, { ...w.credentials, pin: '480716' })).toMatchObject({ outcome: 'refused' });
      }
      expect(await kioskLastMarks(w.kiosk.ctx, w.credentials)).toMatchObject({ outcome: 'refused', fallback: expect.arrayContaining(['browser']) });
      await revokeDevice(w.t.ctx, { deviceId: w.issued.device.id, reason: 'Tablet substituído' });
      await expect(punchAtKiosk(w.kiosk.ctx, { ...w.credentials, idempotencyKey: 'kiosk-revoked-tap' })).rejects.toMatchObject({ code: 'no_permission' });
      await drainOutbox(w.t.ctx);
      await drainOutbox(w.t.ctx);
      const entries = await journal(w.t.ctx, { recorderId: w.binding.recorderId });
      expect(entries.lines.filter(line => line.kind === 'sensitive_event')).toHaveLength(1);
      expect(await verifyJournal(w.t.ctx, { recorderId: w.binding.recorderId })).toMatchObject({ valid: true });
    }
    finally {
      w.undo();
    }
  });
});

// The shared matrix only accepts Host Permission routes. These cases exercise the device principal instead.
it.each([['last-marks', lastMarksRoute], ['statement', statementRoute]] as const)('%s admits this Organization’s bound kiosk only', async (_path, route) => {
  const w = await kioskWorld();
  try {
    const request = { method: 'POST' as const, body: w.credentials };
    const other = await createTestContext({ machine: { id: `device:${w.issued.device.id}`, label: 'Different Organization' } });
    expect(await w.kiosk.request(route, request)).toMatchObject({ status: 200, body: { outcome: 'identified' } });
    for (const denied of [w.session, other]) {
      expect(await denied.request(route, request)).toMatchObject({ status: 403, body: { code: 'no_permission' } });
    }
  }
  finally {
    w.undo();
  }
});
