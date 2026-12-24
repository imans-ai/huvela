/**
 * The `capture` group of the `timeclock` area through its entry point (ADR 0045): Punch Policies as
 * immutable versions, what a punch keeps of the place under each, Capture Evidence apart from the
 * punch with only its commitment in the chain, and the logged reads.
 */
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  captureEvidence, punchPolicies, recordPunch, savePunchPolicy, verifyJournal,
} from '../../../server/areas/timeclock';
import { commitmentText } from '../../../server/areas/timeclock/capture/domain/policy';
import { eraseEvidence, exportEvidence } from '../../../server/areas/timeclock/capture/privacy-handlers';
import { timeclockCaptureEvidence, timeclockPunchPolicy } from '../../../server/areas/timeclock/capture/schema';
import { sha256Hex } from '../../../server/areas/timeclock/journal/hash';
import { timeclockJournal } from '../../../server/areas/timeclock/journal/schema';
import { accessLog } from '../../../server/kernel/audit/schema';
import { linkPerson } from '../../../server/kernel/access';
import { defineCommand, defineQuery } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { LocalDate } from '../../../server/kernel/time';
import { createWorkLocation } from '../../../server/kernel/structure';
import { accessAdministrator, expectAuditEvent, expectImmutable, grantFor, recordTestAuditEvent, seen } from '../../support';
import { administrator, brazilianEntity, hire, worker } from './world';

/** The handlers of the Processing Registry run inside an operation; these wrap them as the privacy module does. */
const exportAs = defineQuery('test.timeclockExportEvidence', (ctx, input: { personId: Id }) => exportEvidence(ctx, input.personId));
const eraseAs = defineCommand('test.timeclockEraseEvidence', async (ctx, input: { personId: Id; legalEntityId: Id }) => {
  await eraseEvidence(ctx, input.personId, { legalEntityId: input.legalEntityId });
  await recordTestAuditEvent(ctx);
});

const key = (n: number) => `capture-key-${String(n).padStart(6, '0')}`;
const POSITION = { latitude: -23.5505, longitude: -46.6333, accuracy: 18.4 };
const NOTICE = 'Sua posição é comparada com as zonas da empresa no momento do ponto.';

async function office() {
  const t = await administrator();
  const entity = await brazilianEntity(t);
  const hired = await hire(t, { legalEntityId: entity });
  const w = await worker(t, hired);
  return { t, entity, hired, w };
}

const evidenceOf = (t: Awaited<ReturnType<typeof administrator>>) =>
  t.db.select().from(timeclockCaptureEvidence).where(eq(timeclockCaptureEvidence.organizationId, t.organization.id));

describe('Punch Policies', () => {
  it('start from the defaults: nothing is listed, nothing is captured and a position is ignored', async () => {
    const { t, w } = await office();
    expect(await punchPolicies(t.ctx, {})).toEqual({ items: [] });
    const result = await recordPunch(w.ctx, { collector: 'mobile', idempotencyKey: key(1), position: POSITION });
    expect(result.receipt).toMatchObject({ hasEvidence: false, annotations: [] });
    expect(await evidenceOf(t)).toEqual([]);
  });

  it('are saved as versions, audited, and never changed afterwards', async () => {
    const { t, hired } = await office();
    const saved = await expectAuditEvent(t, { action: 'timeclock.punch_policy.saved', subject: { kind: 'timeclock_punch_policy' } }, () => savePunchPolicy(t.ctx, {
      establishmentId: hired.establishmentId, methods: ['web', 'mobile'], location: 'zone_only', photo: 'off', noticeText: NOTICE,
    }));
    expect(saved).toMatchObject({ version: 1, location: 'zone_only', assessmentRecorded: false, evidenceRetentionMonths: 12, establishmentId: hired.establishmentId });
    const second = await savePunchPolicy(t.ctx, { establishmentId: hired.establishmentId, methods: ['web'], location: 'off', photo: 'off' }, { expectedVersion: 1 });
    expect(second.version).toBe(2);
    expect((await punchPolicies(t.ctx, {})).items).toEqual([expect.objectContaining({ version: 2, methods: ['web'], location: 'off' })]);
    await expect(savePunchPolicy(t.ctx, { establishmentId: hired.establishmentId, methods: ['web'], location: 'off', photo: 'off' }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ code: 'version_conflict', details: { expected: 1, current: 2 } });
    await expectImmutable(t, timeclockPunchPolicy);
  });

  it('refuse capture without a notice, coordinates or a photo without a recorded assessment, and retention outside its bounds', async () => {
    const { t, hired } = await office();
    const base = { establishmentId: hired.establishmentId, methods: ['web'] as const, photo: 'off' as const };
    await expect(savePunchPolicy(t.ctx, { ...base, location: 'zone_only' })).rejects.toMatchObject({
      code: 'invalid_input', details: { issues: [expect.objectContaining({ path: ['noticeText'], code: 'notice_required' })] },
    });
    await expect(savePunchPolicy(t.ctx, { ...base, location: 'coordinates', noticeText: NOTICE })).rejects.toMatchObject({
      details: { issues: [expect.objectContaining({ path: ['assessmentNote'], code: 'assessment_required' })] },
    });
    await expect(savePunchPolicy(t.ctx, { ...base, location: 'off', photo: 'kiosk', noticeText: NOTICE })).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(savePunchPolicy(t.ctx, { ...base, location: 'off', evidenceRetentionMonths: 3 })).rejects.toMatchObject({
      details: { issues: [expect.objectContaining({ path: ['evidenceRetentionMonths'] })] },
    });
    await expect(savePunchPolicy(t.ctx, { ...base, methods: [], location: 'off' })).rejects.toMatchObject({ code: 'invalid_input' });
    expect((await punchPolicies(t.ctx, {})).items).toEqual([]);
  });

  it('never keep a punch from being recorded: the methods listed are offered, not enforced', async () => {
    const { t, hired, w } = await office();
    await savePunchPolicy(t.ctx, { establishmentId: hired.establishmentId, methods: ['kiosk'], location: 'off', photo: 'off' });
    const result = await recordPunch(w.ctx, { collector: 'web', idempotencyKey: key(1) });
    expect(result.receipt.sequence).toBe(1);
  });
});

describe('what a punch keeps of the place', () => {
  it('evaluates named zones from the pinned policy without retaining the position', async () => {
    const { t, hired, w } = await office();
    const location = await createWorkLocation(t.ctx, { establishmentId: hired.establishmentId, name: 'Portaria', kind: 'office' });
    const policy = await savePunchPolicy(t.ctx, {
      establishmentId: hired.establishmentId, methods: ['web'], location: 'zone_only', photo: 'off', noticeText: NOTICE,
      zones: [{ name: 'Portaria', workLocationId: location.id, latitude: POSITION.latitude, longitude: POSITION.longitude, radiusMeters: 100 }],
    });
    expect(policy.zones).toHaveLength(1);
    const inside = await recordPunch(w.ctx, { collector: 'web', idempotencyKey: key(1), position: POSITION });
    const outside = await recordPunch(w.ctx, { collector: 'web', idempotencyKey: key(2), position: { ...POSITION, latitude: -23.57 } });
    expect(inside.receipt.annotations).not.toContain('zone_unknown');
    expect(inside.receipt.annotations).not.toContain('outside_zone');
    expect(outside.receipt.annotations).toContain('outside_zone');
    expect(await evidenceOf(t)).toEqual([]);
  });
  it('keeps only the result under zone_only: the coordinates are discarded, and with no zone configured the place is unknown', async () => {
    const { t, hired, w } = await office();
    await savePunchPolicy(t.ctx, { establishmentId: hired.establishmentId, methods: ['web', 'mobile'], location: 'zone_only', photo: 'off', noticeText: NOTICE });
    const withPosition = await recordPunch(w.ctx, { collector: 'mobile', idempotencyKey: key(1), position: POSITION });
    const without = await recordPunch(w.ctx, { collector: 'mobile', idempotencyKey: key(2) });
    expect(withPosition.receipt).toMatchObject({ hasEvidence: false, annotations: expect.arrayContaining(['zone_unknown']) });
    expect(without.receipt.annotations).toContain('zone_unknown');
    expect(await evidenceOf(t)).toEqual([]);
    const [row] = await t.db.select().from(timeclockJournal).where(eq(timeclockJournal.id, withPosition.receipt.journalId));
    expect(JSON.stringify(row)).not.toContain('23.55');
  });

  it('keeps coordinates apart from the punch under coordinates, and the punch\'s hash covers only their commitment', async () => {
    const { t, hired, w } = await office();
    const policy = await savePunchPolicy(t.ctx, {
      establishmentId: hired.establishmentId, methods: ['web', 'mobile'], location: 'coordinates', photo: 'off', noticeText: NOTICE, assessmentNote: 'RIPD 2026-03 aprovado', evidenceRetentionMonths: 6,
    });
    expect(policy.assessmentRecorded).toBe(true);
    const result = await recordPunch(w.ctx, { collector: 'mobile', idempotencyKey: key(1), position: POSITION });
    const [evidence] = await evidenceOf(t);
    expect(result.receipt.hasEvidence).toBe(true);
    expect(evidence).toMatchObject({
      journalId: result.receipt.journalId, personId: hired.personId, relationshipId: hired.relationshipId, latitude: '-23.5505', longitude: '-46.6333', accuracyMeters: 18,
      photoDocumentId: null, ipAddress: null, disposeOn: '2027-05-14',
    });
    const [row] = await t.db.select().from(timeclockJournal).where(eq(timeclockJournal.id, result.receipt.journalId));
    expect(row!.punchPolicyVersionId).toBe(policy.id);
    expect(row!.evidenceCommitment).toBe(sha256Hex(commitmentText({ salt: evidence!.salt, position: POSITION, photoDocumentId: null, ipAddress: null })));
    expect(evidence!.commitment).toBe(row!.evidenceCommitment);
    expect(JSON.stringify(row)).not.toContain('23.5505');

    // Disposing of the evidence leaves both chains verifiable.
    await t.db.delete(timeclockCaptureEvidence).where(eq(timeclockCaptureEvidence.id, evidence!.id));
    expect(await verifyJournal(t.ctx, { recorderId: result.receipt.recorder.id })).toMatchObject({ valid: true, checked: 1 });
  });

  it('keeps the request\'s address with the evidence, and records a punch whose device sent no position', async () => {
    const { t, hired, w } = await office();
    await savePunchPolicy(t.ctx, { establishmentId: hired.establishmentId, methods: ['web'], location: 'coordinates', photo: 'off', noticeText: NOTICE, assessmentNote: 'RIPD 2026-03' });
    const routePunch = (await import('../../../server/api/huvela/ui/timeclock/me/punches.post')).default;
    const sent = await w.request<{ receipt: { journalId: string; hasEvidence: boolean } }>(routePunch, {
      method: 'POST', headers: { 'idempotency-key': key(1), 'x-forwarded-for': '203.0.113.9' }, body: { collector: 'web', idempotencyKey: key(1), position: POSITION },
    });
    expect(sent.status).toBe(201);
    expect(sent.body.receipt.hasEvidence).toBe(true);
    expect((await evidenceOf(t))[0]).toMatchObject({ ipAddress: '203.0.113.9' });
    const noPosition = await recordPunch(w.ctx, { collector: 'web', idempotencyKey: key(2) });
    expect(noPosition.receipt).toMatchObject({ hasEvidence: false, annotations: expect.arrayContaining(['zone_unknown']) });
  });
});

describe('reading Capture Evidence', () => {
  async function withEvidence() {
    const { t, entity, hired, w } = await office();
    await savePunchPolicy(t.ctx, { establishmentId: hired.establishmentId, methods: ['web', 'mobile'], location: 'coordinates', photo: 'off', noticeText: NOTICE, assessmentNote: 'RIPD 2026-03' });
    const result = await recordPunch(w.ctx, { collector: 'mobile', idempotencyKey: key(1), position: POSITION });
    return { t, entity, hired, w, journalId: result.receipt.journalId };
  }

  it('lets the worker read their own, and logs it', async () => {
    const { t, hired, w, journalId } = await withEvidence();
    const view = await captureEvidence(w.ctx, { journalId, mine: true });
    expect(view).toMatchObject({ journalId, latitude: '-23.5505', longitude: '-46.6333', accuracyMeters: 18, hasPhoto: false, disposeOn: '2027-11-14' });
    const logged = await t.db.select().from(accessLog).where(and(eq(accessLog.organizationId, t.organization.id), eq(accessLog.subjectKind, 'timeclock_capture_evidence')));
    expect(logged.length).toBeGreaterThan(0);
    expect(logged.every(entry => entry.actorId === w.session.user.id && entry.personIds?.includes(hired.personId))).toBe(true);
  });

  it('lets a holder of the protected-data capability read anyone\'s in scope, with a reason, and logs the reason', async () => {
    const { t, journalId } = await withEvidence();
    await expect(captureEvidence(t.ctx, { journalId, reason: '' })).rejects.toMatchObject({ code: 'invalid_input' });
    const view = await captureEvidence(t.ctx, { journalId, reason: 'Contestação do ponto de 14/11 aberta pelo colaborador' });
    expect(view).toMatchObject({ latitude: '-23.5505', hidden: [] });
    const logged = await t.db.select().from(accessLog).where(and(eq(accessLog.organizationId, t.organization.id), eq(accessLog.actorId, t.session.user.id), eq(accessLog.subjectKind, 'timeclock_capture_evidence')));
    expect(logged.length).toBeGreaterThan(0);
    expect(logged.every(entry => entry.reason === 'Contestação do ponto de 14/11 aberta pelo colaborador')).toBe(true);
  });

  it('shows it to no manager and to no other worker, whatever else they may read of the report', async () => {
    const { t, entity, hired, journalId } = await withEvidence();
    const boss = await hire(t, { legalEntityId: entity });
    const peer = await worker(t, await hire(t, { legalEntityId: entity }));
    // A reporting line: `hired` reports to `boss` (the fake people port serves the access kernel).
    t.people.addRelationship({ relationshipId: hired.relationshipId, personId: hired.personId, legalEntityId: entity, start: LocalDate.parse('2024-01-02'), establishmentId: hired.establishmentId, managerId: boss.relationshipId });
    const manager = await t.asUser({ id: 'the-manager' }, { permissions: ['huvela.self.use', 'huvela.team.use', 'huvela.protected.read', 'huvela.timeclock.manage'] });
    await seen(manager);
    await linkPerson((await accessAdministrator(t)).ctx, { userId: manager.session.user.id, personId: boss.personId, reason: 'Test link' });
    await grantFor(t, manager, { capabilities: ['huvela.team.use', 'huvela.timeclock.manage'], dataClasses: ['directory', 'employment', 'time'] });
    // The reporting line reads the report's time, never the protected class, even with the Host Permission.
    await expect(captureEvidence(manager.ctx, { journalId, reason: 'Curiosidade' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(captureEvidence(manager.ctx, { journalId, mine: true })).rejects.toMatchObject({ code: 'not_found' });
    await expect(captureEvidence(peer.ctx, { journalId, mine: true })).rejects.toMatchObject({ code: 'not_found' });
    await expect(captureEvidence(peer.ctx, { journalId, reason: 'Curiosidade' })).rejects.toMatchObject({ code: 'no_permission' });
  });

  it('is exported with the person\'s data and deleted whole with the end of its purpose', async () => {
    const { t, entity, hired, journalId } = await withEvidence();
    const exported = await exportAs(t.ctx, { personId: hired.personId }) as { captureEvidence: { journalId: string; latitude: string }[] };
    expect(exported.captureEvidence).toEqual([expect.objectContaining({ journalId, latitude: '-23.5505' })]);
    await eraseAs(t.ctx, { personId: hired.personId, legalEntityId: entity });
    expect(await evidenceOf(t)).toEqual([]);
  });
});
