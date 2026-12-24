/**
 * Lots, the ledger and policies through the area's entry point (ADR 0031): a new policy version
 * reconciles the open cycle with one adjustment and is simulated first; a closed cycle carries what
 * is left into a lot that expires; two matching policies are a conflict a person resolves; the
 * opening-balance sheet validates, previews, commits and reverts through the import kernel; a
 * statutory regime is replayed into lots keyed by its sequence, each change of entitlement posted
 * once.
 */
import { and, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { relationshipsIn } from '../../../server/areas/people';
import {
  assignmentConflicts, balances, draftRequest, ledger, reconcile, resolveAssignmentConflict, savePolicy, simulatePolicy,
} from '../../../server/areas/time-off';
import { timeOffEntitlementLot, timeOffLedgerEntry } from '../../../server/areas/time-off/schema';
import { Quantity } from '../../../server/areas/time-off/entitlements/domain/quantity';
import type { Id } from '../../../server/kernel/ids';
import { COMMIT_JOB, VALIDATE_JOB, commitRun, getRun, previewRun, registerImportJobs, revertRun, startRun, validateRun } from '../../../server/kernel/import';
import { notification } from '../../../server/kernel/notifications/schema';
import { listLegalEntities } from '../../../server/kernel/structure';
import { Instant } from '../../../server/kernel/time';
import { brEntitlementRegimes } from '../../../server/packs/br/time-off';
import { expectAuditEvent } from '../../support';
import { ANNUAL_LEAVE, COMPANY_RULES, type World, companyPolicy, day, hire, self, settle, world } from './world';

afterEach(() => {
  vi.clearAllMocks();
});

const annual = async (w: World, relationshipId: Id, asOf?: string) =>
  (await balances(w.t.ctx, { relationshipId, ...(asOf ? { asOf: day(asOf) } : {}) })).types.find(type => type.absenceTypeCode === ANNUAL_LEAVE);

describe('a new policy version', () => {
  let w: World;
  let policy: { id: Id; version: number };
  let worker: Id;

  beforeAll(async () => {
    w = await world();
    policy = await companyPolicy(w);
    worker = (await hire(w)).id;
    await settle(w);
  });

  it('is simulated on real people of the audience before it is saved', async () => {
    const simulation = await simulatePolicy(w.t.ctx, {
      absenceTypeCode: ANNUAL_LEAVE,
      rules: { ...COMPANY_RULES, quantity: Quantity.of(25) },
      audience: { legalEntityIds: [w.lisbon], establishmentIds: [], relationshipKinds: ['employee'], workerCategories: [], unitIds: [] },
      validFrom: day('2026-11-01'),
    });
    expect(simulation.total).toBe(1);
    expect(simulation.people).toEqual([expect.objectContaining({ relationshipId: worker, planned: '25', current: '22', delta: '3' })]);
  });

  it('reconciles the open cycle with one adjustment for the step that changed, once', async () => {
    expect((await annual(w, worker))?.total.earned).toBe('22');
    const saved = await expectAuditEvent(w.t, { action: 'time-off.policy.versioned', subject: { kind: 'time_off_policy' } }, () => savePolicy(w.t.ctx, {
      id: policy.id,
      name: 'Férias anuais',
      absenceTypeCode: ANNUAL_LEAVE,
      rules: { ...COMPANY_RULES, quantity: Quantity.of(25) },
      audience: { legalEntityIds: [w.lisbon], establishmentIds: [], relationshipKinds: ['employee'], workerCategories: [], unitIds: [] },
      validFrom: day('2026-11-01'),
      state: 'active',
    }, { expectedVersion: policy.version }));
    expect(saved.versionNumber).toBe(2);
    await reconcile(w.t.ctx, { relationshipId: worker });
    await reconcile(w.t.ctx, { relationshipId: worker });
    expect((await ledger(w.t.ctx, { relationshipId: worker })).map(entry => [entry.kind, entry.quantity])).toEqual([['grant', '22'], ['adjustment', '3']]);
    expect((await annual(w, worker))?.total.available).toBe('25');
  });

  it('refuses a stale version and a version that starts before the previous one', async () => {
    const input = {
      id: policy.id, name: 'Férias anuais', absenceTypeCode: ANNUAL_LEAVE, rules: COMPANY_RULES, state: 'active' as const,
      audience: { legalEntityIds: [w.lisbon], establishmentIds: [], relationshipKinds: ['employee' as const], workerCategories: [], unitIds: [] },
    };
    await expect(savePolicy(w.t.ctx, { ...input, validFrom: day('2026-12-01') }, { expectedVersion: policy.version })).rejects.toMatchObject({ code: 'version_conflict' });
    await expect(savePolicy(w.t.ctx, { ...input, validFrom: day('2026-10-01') }, { expectedVersion: policy.version + 1 })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.time_off_entitlements.errors.version_before_previous' });
    await expect(savePolicy(w.t.ctx, { ...input, id: null, absenceTypeCode: 'generic.sickness', validFrom: day('2026-12-01') })).rejects.toMatchObject({ code: 'invalid_input' });
  });
});

describe('closing a cycle', () => {
  it('carries what is left into a lot that expires after three months, and expires it then', async () => {
    const w = await world();
    await companyPolicy(w);
    const hired = await hire(w);
    await settle(w);
    const user = await self(w, hired, 'carry-worker');
    const taken = await draftRequest(user.ctx, { absenceTypeCode: ANNUAL_LEAVE, periods: [{ startsOn: day('2026-12-21'), endsOn: day('2026-12-24'), dayPart: 'full' }], submit: true });
    expect(taken.state).toBe('pending');

    w.clock.set(Instant.parse('2027-01-05T12:00:00.000Z'));
    await reconcile(w.t.ctx, { relationshipId: hired.id });
    const january = await annual(w, hired.id);
    const lots = january?.lots ?? [];
    // The four days the pending request holds stay on the closed lot; the rest is carried.
    expect(lots.map(lot => [lot.key.split(':')[0], lot.state, lot.balance, lot.reserved]).sort()).toEqual([
      ['carry', 'vested', '18', '0'],
      ['policy', 'closed', '4', '4'],
      ['policy', 'vested', '22', '0'],
    ]);
    const carried = lots.find(lot => lot.key.startsWith('carry:'));
    expect(carried).toMatchObject({ earnFrom: '2026-01-01', expiresOn: '2027-04-01', deadline: '2027-03-31' });
    const created = await w.t.db.select().from(notification).where(and(eq(notification.organizationId, w.t.organization.id), eq(notification.type, 'time-off.balance_changed')));
    expect(created.length).toBeGreaterThan(0);

    w.clock.set(Instant.parse('2027-04-02T12:00:00.000Z'));
    await reconcile(w.t.ctx, { relationshipId: hired.id });
    const april = await annual(w, hired.id);
    expect(april?.lots.find(lot => lot.key.startsWith('carry:'))).toMatchObject({ state: 'expired', balance: '0', expired: '18' });
  });
});

describe('two policies that match one relationship', () => {
  it('are a conflict that assigns nothing until a person chooses', async () => {
    const w = await world();
    const first = await companyPolicy(w);
    await savePolicy(w.t.ctx, {
      name: 'Férias da equipa de Lisboa',
      absenceTypeCode: ANNUAL_LEAVE,
      rules: { ...COMPANY_RULES, quantity: Quantity.of(23) },
      audience: { legalEntityIds: [w.lisbon], establishmentIds: [], relationshipKinds: [], workerCategories: [], unitIds: [] },
      validFrom: day('2026-01-01'),
      state: 'active',
    });
    const hired = await hire(w);
    await settle(w);
    await reconcile(w.t.ctx, { relationshipId: hired.id });
    expect((await annual(w, hired.id))?.lots ?? []).toEqual([]);
    const conflicts = await assignmentConflicts(w.t.ctx, {});
    expect(conflicts).toEqual([expect.objectContaining({ relationshipId: hired.id, absenceTypeCode: ANNUAL_LEAVE })]);
    expect(conflicts[0]?.policies.map(item => item.name).sort()).toEqual(['Férias anuais', 'Férias da equipa de Lisboa']);
    await resolveAssignmentConflict(w.t.ctx, { relationshipId: hired.id, absenceTypeCode: ANNUAL_LEAVE, policyId: first.id, from: day('2026-01-01'), reason: 'A política geral vale para ela.' });
    await reconcile(w.t.ctx, { relationshipId: hired.id });
    expect(await assignmentConflicts(w.t.ctx, {})).toEqual([]);
    expect((await annual(w, hired.id))?.total.earned).toBe('22');
  });
});

describe('the opening-balance sheet', () => {
  it('validates, previews, commits and reverts opening lots named by Registration Number', async () => {
    const w = await world();
    registerImportJobs({ clock: w.t.clock });
    await companyPolicy(w, { method: 'manual' });
    const hired = await hire(w);
    await settle(w);
    const [listed] = await relationshipsIn(w.t.ctx, { legalEntityIds: [w.lisbon], on: day('2026-11-14'), reader: 'organization', filters: { personIds: [hired.personId] } });
    const number = listed?.registrationNumber;
    expect(number).toBeTruthy();
    const taxId = (await listLegalEntities(w.t.ctx, {})).find(entity => entity.id === w.lisbon)!.taxId;
    const header = 'Country [legal_entity_country],Tax ID [legal_entity_tax_id],Number [registration_number],Type [absence_type_code],Quantity [quantity],Use by [use_by]';
    const started = await startRun(w.t.ctx, {
      files: [{ name: 'time-off.opening_balances.csv', content: Buffer.from([header, `PT,${taxId},${number},${ANNUAL_LEAVE},4.5,2026-12-31`, `PT,${taxId},999999,${ANNUAL_LEAVE},1,`].join('\n'), 'utf8').toString('base64') }],
      mode: 'initial_load',
      cutoverDate: day('2026-11-01'),
    });
    await validateRun(w.t.ctx, { runId: started.id }, { expectedVersion: started.version });
    await w.t.jobs.run({ name: VALIDATE_JOB });
    const preview = await previewRun(w.t.ctx, { runId: started.id });
    expect(preview.rows.map(row => row.action)).toEqual(['create', null]);
    expect(preview.rows[1]?.issues.map(issue => issue.code)).toEqual(['huvela.time_off_entitlements.import.issues.relationship_unknown']);

    // The row that names nobody is left out of a second run, which commits.
    const clean = await startRun(w.t.ctx, {
      files: [{ name: 'time-off.opening_balances.csv', content: Buffer.from([header, `PT,${taxId},${number},${ANNUAL_LEAVE},4.5,2026-12-31`].join('\n'), 'utf8').toString('base64') }],
      mode: 'initial_load',
      cutoverDate: day('2026-11-01'),
    });
    await validateRun(w.t.ctx, { runId: clean.id }, { expectedVersion: clean.version });
    await w.t.jobs.run({ name: VALIDATE_JOB });
    const validated = await getRun(w.t.ctx, { runId: clean.id });
    await commitRun(w.t.ctx, { runId: validated.id }, { expectedVersion: validated.version });
    await w.t.jobs.run({ name: COMMIT_JOB });
    const committed = await getRun(w.t.ctx, { runId: clean.id });
    expect(committed, JSON.stringify(committed.failure)).toMatchObject({ state: 'committed', createdRecords: 1 });
    expect((await annual(w, hired.id))?.lots).toEqual([expect.objectContaining({ source: 'opening', earned: '4.5', useBy: '2026-12-31' })]);

    const reverted = await revertRun(w.t.ctx, { runId: committed.id }, { expectedVersion: committed.version });
    expect(reverted.state).toBe('reverted');
    const after = await annual(w, hired.id);
    expect(after?.lots).toEqual([expect.objectContaining({ source: 'opening', state: 'closed', balance: '0' })]);
  });
});

describe('a statutory regime', () => {
  let entitled = '30';

  // The br pack's own regime, its answer replaced so that the entitlement can change between runs.
  beforeAll(() => {
    vi.spyOn(brEntitlementRegimes.implementation, 'evaluate').mockImplementation((_code, input) => ({
      status: 'evaluated',
      pins: [],
      periods: [{
        sequence: 1,
        earnFrom: input.relationship.start,
        earnTo: day('2025-01-01'),
        availableFrom: day('2025-01-02'),
        useBy: day('2026-12-31'),
        expiresOn: null,
        state: 'vested',
        entitled,
        basis: { lines: [{ key: 'huvela.time_off_entitlements.basis.opening' }] },
      }],
    }));
  });

  afterAll(() => {
    vi.restoreAllMocks();
  });

  it('is replayed into one lot per period, each change of entitlement posted once and in order', async () => {
    const w = await world();
    const hired = await hire(w, { legalEntityId: w.brazil });
    await settle(w);
    await reconcile(w.t.ctx, { relationshipId: hired.id });
    entitled = '24';
    await reconcile(w.t.ctx, { relationshipId: hired.id });
    await reconcile(w.t.ctx, { relationshipId: hired.id });
    entitled = '30';
    await reconcile(w.t.ctx, { relationshipId: hired.id });
    const lots = await w.t.db.select().from(timeOffEntitlementLot).where(eq(timeOffEntitlementLot.relationshipId, hired.id));
    expect(lots.map(lot => [lot.key, lot.source, lot.regimeSequence])).toEqual([['regime:br.clt_vacation:1', 'regime', 1]]);
    const entries = await w.t.db.select().from(timeOffLedgerEntry).where(eq(timeOffLedgerEntry.lotId, lots[0]!.id));
    expect(entries.map(entry => [entry.kind, entry.quantity, entry.idempotencyKey]).sort((a, b) => String(a[2]).localeCompare(String(b[2])))).toEqual([
      ['grant', '30', `regime:${lots[0]!.id}:0`],
      ['regime_adjustment', '-6', `regime:${lots[0]!.id}:1`],
      ['regime_adjustment', '6', `regime:${lots[0]!.id}:2`],
    ]);
    const view = (await balances(w.t.ctx, { relationshipId: hired.id })).types.find(type => type.absenceTypeCode === 'br.vacation');
    expect(view).toMatchObject({ status: 'known', total: { available: '30' } });
  });
});
