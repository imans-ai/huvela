/**
 * The `recorders` group of the `timeclock` area through its entry point (ADR 0040): the built-in
 * Recorder a punch lands on, the classification a pack gives it and the claim it never makes,
 * external Recorders added by hand, closing, and the Access Profile shipped for the people who
 * manage them.
 */
import { describe, expect, it } from 'vitest';
import { closeRecorder, recordPunch, recorders, saveRecorder, verifyJournal } from '../../../server/areas/timeclock';
import { getProfile, listProfiles } from '../../../server/kernel/access';
import { defaults as timeclockDefaults } from '../../../server/areas/timeclock/defaults';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { accessAdministrator, expectAuditEvent } from '../../support';
import { administrator, brazilianEntity, hire, portugueseEntity, worker } from './world';
import { testEstablishment } from '../people/placement';

const key = (n: number) => `recorders-key-${String(n).padStart(6, '0')}`;
const CLOCK = { maker: 'Relógio Exemplo', model: 'RX-1', serial: '0000000000', program: null } as const;

describe('the built-in Recorder', () => {
  it('is created by the first punch of its place, as managerial in Brazil, and listed with its chain head', async () => {
    const t = await administrator();
    const entity = await brazilianEntity(t);
    const w = await worker(t, await hire(t, { legalEntityId: entity }));
    expect((await recorders(t.ctx, {})).items).toEqual([]);
    const result = await expectAuditEvent(t, { action: 'timeclock.recorder.created', subject: { kind: 'timeclock_recorder' } }, () => recordPunch(w.ctx, { collector: 'web', idempotencyKey: key(1) }));
    const { items } = await recorders(t.ctx, {});
    expect(items).toEqual([expect.objectContaining({
      id: result.receipt.recorder.id,
      kind: 'builtin',
      state: 'active',
      name: 'Sede Alfa Ponto 1 Ltda.',
      legalEntityName: 'Alfa Ponto 1 Ltda.',
      classification: { code: 'managerial', labelKey: 'huvela.pack.br.timeclock.classifications.managerial', formal: false, receiptNoticeKey: 'huvela.pack.br.timeclock.receipt_notices.managerial' },
      precisionSeconds: 60,
      lastSequence: 1,
      externalIdentity: null,
    })]);
  });

  it('has no classification and keeps the second of precision under the generic pack', async () => {
    const t = await administrator();
    const w = await worker(t, await hire(t, { legalEntityId: await portugueseEntity(t) }));
    await recordPunch(w.ctx, { collector: 'web', idempotencyKey: key(1) });
    expect((await recorders(t.ctx, {})).items).toEqual([expect.objectContaining({ classification: null, precisionSeconds: 1, name: 'Alfa Ponto Europa, Lda.' })]);
  });
});

describe('external Recorders', () => {
  it('are added with the pack\'s classification and who made them, and audited', async () => {
    const t = await administrator();
    const entity = await brazilianEntity(t);
    const establishment = await testEstablishment(t, entity);
    const added = await expectAuditEvent(t, { action: 'timeclock.recorder.created', subject: { kind: 'timeclock_recorder' } }, () => saveRecorder(t.ctx, {
      legalEntityId: entity, establishmentId: establishment, kind: 'external_device', name: '  Relógio da fábrica ', classification: 'rep_c', externalIdentity: CLOCK,
    }));
    expect(added).toMatchObject({
      kind: 'external_device', state: 'active', name: 'Relógio da fábrica', establishmentId: establishment, lastSequence: 0, version: 1,
      classification: { code: 'rep_c', formal: true }, externalIdentity: CLOCK,
    });
    const program = await saveRecorder(t.ctx, { legalEntityId: entity, kind: 'external_program', name: 'Sistema legado', classification: 'managerial' });
    expect(program).toMatchObject({ kind: 'external_program', classification: { code: 'managerial', formal: false }, externalIdentity: null });
    expect((await recorders(t.ctx, {})).items.map(item => item.name).sort()).toEqual(['Relógio da fábrica', 'Sistema legado']);
  });

  it('are refused a classification whose backing is missing (a REP-A names its agreement clause: external-recorders.test.ts), one the pack does not know, and a missing one', async () => {
    const t = await administrator();
    const entity = await brazilianEntity(t);
    const base = { legalEntityId: entity, kind: 'external_device' as const, name: 'Relógio' };
    await expect(saveRecorder(t.ctx, { ...base, classification: 'rep_p' })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'classification_needs_backing' } });
    await expect(saveRecorder(t.ctx, { ...base, classification: 'rep_a' })).rejects.toMatchObject({ details: { rule: 'backing_required' } });
    await expect(saveRecorder(t.ctx, { ...base, classification: 'rep_x' })).rejects.toMatchObject({ details: { rule: 'classification_required' } });
    await expect(saveRecorder(t.ctx, base)).rejects.toMatchObject({ details: { rule: 'classification_required' } });
    expect((await recorders(t.ctx, {})).items).toEqual([]);
  });

  it('carry no classification where the pack has none, and are refused one', async () => {
    const t = await administrator();
    const lisbon = await portugueseEntity(t);
    await expect(saveRecorder(t.ctx, { legalEntityId: lisbon, kind: 'external_device', name: 'Relógio', classification: 'managerial' })).rejects.toMatchObject({ details: { rule: 'no_classification_here' } });
    expect(await saveRecorder(t.ctx, { legalEntityId: lisbon, kind: 'external_device', name: 'Relógio' })).toMatchObject({ classification: null });
  });

  it('are refused without a name, a Legal Entity or an external kind, and an Establishment of another Legal Entity', async () => {
    const t = await administrator();
    const entity = await brazilianEntity(t);
    const other = await brazilianEntity(t, 2);
    const foreignEstablishment = await testEstablishment(t, other);
    await expect(saveRecorder(t.ctx, { legalEntityId: entity, kind: 'external_device', name: '   ', classification: 'rep_c' })).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(saveRecorder(t.ctx, { kind: 'external_device', name: 'X' })).rejects.toMatchObject({ details: { rule: 'legal_entity_required' } });
    await expect(saveRecorder(t.ctx, { legalEntityId: entity, name: 'X' })).rejects.toMatchObject({ details: { rule: 'kind_required' } });
    await expect(saveRecorder(t.ctx, { legalEntityId: entity, kind: 'external_device', name: 'X', classification: 'rep_c', establishmentId: foreignEstablishment }))
      .rejects.toMatchObject({ details: { rule: 'establishment_of_another_legal_entity' } });
  });

  it('are renamed under the version the screen read, and a built-in Recorder only its name', async () => {
    const t = await administrator();
    const entity = await brazilianEntity(t);
    const w = await worker(t, await hire(t, { legalEntityId: entity }));
    const clock = await saveRecorder(t.ctx, { legalEntityId: entity, kind: 'external_device', name: 'Relógio', classification: 'rep_c', externalIdentity: CLOCK });
    const renamed = await saveRecorder(t.ctx, { id: clock.id, name: 'Relógio da portaria', externalIdentity: { ...CLOCK, serial: '0000000001' } }, { expectedVersion: 1 });
    expect(renamed).toMatchObject({ name: 'Relógio da portaria', version: 2, classification: { code: 'rep_c' }, externalIdentity: { serial: '0000000001' } });
    await expect(saveRecorder(t.ctx, { id: clock.id, name: 'Outro' }, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'version_conflict' });

    const builtin = (await recordPunch(w.ctx, { collector: 'web', idempotencyKey: key(1) })).receipt.recorder;
    const named = await saveRecorder(t.ctx, { id: builtin.id, name: 'Portaria principal', externalIdentity: CLOCK });
    expect(named).toMatchObject({ name: 'Portaria principal', kind: 'builtin', externalIdentity: null, classification: { code: 'managerial' } });
  });
});

describe('closing a Recorder', () => {
  it('stops it recording, keeps its chain, and frees a built-in Recorder\'s place for a new one with its own sequence', async () => {
    const t = await administrator();
    const entity = await brazilianEntity(t);
    const w = await worker(t, await hire(t, { legalEntityId: entity }));
    const first = (await recordPunch(w.ctx, { collector: 'web', idempotencyKey: key(1) })).receipt;
    const closed = await expectAuditEvent(t, { action: 'timeclock.recorder.closed', subject: { kind: 'timeclock_recorder', id: first.recorder.id }, reason: 'Troca por um Recorder registrado' }, () =>
      closeRecorder(t.ctx, { recorderId: first.recorder.id, reason: 'Troca por um Recorder registrado' }, { expectedVersion: 1 }));
    expect(closed.state).toBe('closed');
    const next = (await recordPunch(w.ctx, { collector: 'web', idempotencyKey: key(2) })).receipt;
    expect(next.recorder.id).not.toBe(first.recorder.id);
    expect(next.sequence).toBe(1);
    expect(next.prevHash).toBe('0'.repeat(64));
    expect(await verifyJournal(t.ctx, { recorderId: first.recorder.id })).toMatchObject({ valid: true, checked: 1 });
    expect(await verifyJournal(t.ctx, { recorderId: next.recorder.id })).toMatchObject({ valid: true, checked: 1 });
    expect((await recorders(t.ctx, {})).items.map(item => item.state).sort()).toEqual(['active', 'closed']);
  });

  it('is refused twice, and a closed Recorder is not renamed', async () => {
    const t = await administrator();
    const entity = await brazilianEntity(t);
    const added = await saveRecorder(t.ctx, { legalEntityId: entity, kind: 'external_device', name: 'Relógio', classification: 'rep_c' });
    const closed = await closeRecorder(t.ctx, { recorderId: added.id });
    expect(closed).toMatchObject({ state: 'closed', version: 2 });
    await expect(closeRecorder(t.ctx, { recorderId: added.id })).rejects.toMatchObject({ details: { rule: 'recorder_closed' } });
    await expect(saveRecorder(t.ctx, { id: added.id, name: 'Outro' })).rejects.toMatchObject({ details: { rule: 'recorder_closed' } });
    await expect(closeRecorder(t.ctx, { recorderId: '01a1dd71-3430-77e4-8c12-3aabaff17c64' as never })).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('the Access Profiles the area ships', () => {
  it('adds a time administrator profile and gives the administrator the right to manage Recorders', async () => {
    const t = await administrator();
    const unregister = [registerDefaults('access', accessDefaults), registerDefaults('timeclock', timeclockDefaults)];
    try {
      await ensureDefaults(t.ctx);
    }
    finally {
      for (const stop of unregister) stop();
    }
    const admin = await accessAdministrator(t);
    const profiles = await listProfiles(admin.ctx, {});
    const shipped = profiles.find(profile => profile.key === 'timeclock.time_administrator');
    expect(shipped).toMatchObject({ isDefault: true, labelKey: 'huvela.timeclock.profiles.time_administrator' });
    expect(shipped!.current).toMatchObject({ capabilities: ['huvela.timeclock.manage'], dataClasses: ['directory', 'employment', 'time'] });
    const administratorProfile = await getProfile(admin.ctx, { id: profiles.find(profile => profile.key === 'administrator')!.id });
    expect(administratorProfile.current.capabilities).toContain('huvela.timeclock.manage');
  });
});
