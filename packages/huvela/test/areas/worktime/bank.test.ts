import { expect, it } from 'vitest';
import manualRoute from '../../../server/api/huvela/ui/worktime/hour-bank/manual-entries.post';
import { cancelCompensatory, recordCompensatory } from '../../../server/areas/time-off';
import { LocalTime } from '../../../server/kernel/time';
import { bankAtClosing, hourBank, hourBankPlans, myHourBank, postManualEntry, requestTreatment, saveHourBankPlan } from '../../../server/areas/worktime';
import { defaults as timeclockDefaults } from '../../../server/areas/timeclock/defaults';
import { defaults as worktimeDefaults } from '../../../server/areas/worktime/defaults';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { decideCase } from '../../../server/kernel/approvals';
import { storeDocument } from '../../../server/kernel/documents';
import { defaults as documentDefaults } from '../../../server/kernel/documents/defaults';
import { defineCommand, defineQuery } from '../../../server/kernel/http';
import { Id, newId } from '../../../server/kernel/ids';
import { myNotifications } from '../../../server/kernel/notifications';
import { runDue } from '../../../server/kernel/scheduler';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { expectAuditEvent, grantFor, recordTestAuditEvent } from '../../support';
import { worker } from '../timeclock/world';
import { grantReference } from './treatment-world';
import { administrator, brazilianEntity, day, hire } from './world';

registerDefaults('access', accessDefaults);
registerDefaults('documents', documentDefaults);
registerDefaults('timeclock', timeclockDefaults);
registerDefaults('worktime', worktimeDefaults);

const post = defineCommand('test.closeBank', async (ctx, input: { sheet: Parameters<typeof bankAtClosing.post>[1]; days: Parameters<typeof bankAtClosing.post>[2] }) => {
  const result = await bankAtClosing.post(ctx, input.sheet, input.days);
  await recordTestAuditEvent(ctx);
  return result;
});
const statement = defineQuery('test.bankStatement', (ctx, input: { sheet: Parameters<typeof bankAtClosing.statement>[1]; findings: Parameters<typeof bankAtClosing.statement>[2] }) =>
  bankAtClosing.statement(ctx, input.sheet, input.findings));

async function world() {
  const t = await administrator();
  const legalEntityId = await brazilianEntity(t);
  const version = {
    effectiveFrom: day('2026-10-01'), modality: 'same_period', windowMonths: 1, creditFactor: '1',
    feeds: { overtime_band_1: 'bank', overtime_band_2: 'pay', overtime_holiday: 'pay', overtime_rest_day: 'pay' },
    dailyCreditMaxSeconds: 7200, balanceMaxSeconds: 5400, negativeMaxSeconds: 1800, negativeAtTermination: 'forgive',
  } as const;
  const input = { legalEntityId, code: 'warehouse', name: 'Banco do armazém', version };
  const plan = await saveHourBankPlan(t.ctx, input);
  const person = await hire(t, { legalEntityId, start: '2026-10-01', arrangement: { hourBankPlanVersionId: plan.versions[0]!.id } });
  return { t, person, plan, input };
}

it('versions a plan without changing enrolment; at closing caps become overtime and the same-period remainder is paid', async () => {
  const { t, person, plan, input } = await world();
  const date = day('2026-10-20');
  const enrolled = plan.versions[0]!.id;
  const key = { relationshipId: person.relationshipId, date };
  expect(await hourBank.position(t.ctx, key)).toMatchObject({ enrolment: { planVersionId: enrolled }, posted: { balanceSeconds: 0 } });
  const next = { ...input, planId: plan.id, version: { ...input.version, effectiveFrom: day('2026-10-10') } };
  await expect(saveHourBankPlan(t.ctx, next, { expectedVersion: plan.version - 1 })).rejects.toMatchObject({ code: 'version_conflict' });
  await expectAuditEvent(t, { action: 'worktime.hour_bank_plan.versioned' }, () => saveHourBankPlan(t.ctx, next, { expectedVersion: plan.version }));
  expect((await hourBankPlans(t.ctx, { legalEntityId: person.legalEntityId }))[0]?.versions).toHaveLength(2);
  expect((await hourBank.position(t.ctx, key)).enrolment?.planVersionId).toBe(enrolled);
  const sheet = { ...person, id: newId(), startsOn: day('2026-10-01'), endsOn: day('2026-10-31'), sheetVersion: 1, final: false };
  const result = await expectAuditEvent(t, { action: 'worktime.hour_bank.posted' }, () => post(t.ctx, {
    sheet, days: [{ relationshipId: person.relationshipId, day: date, resultId: null, quantities: {}, overtime: [{ kind: 'overtime_band_1', seconds: 9000, night: false, destination: 'bank' }] }],
  }));
  expect(result).toMatchObject({
    toPay: [{ seconds: 1800 }, { seconds: 1800 }],
    quantities: [{ kind: 'hour_bank_payout', seconds: 5400, premiumRate: '0.5' }],
    balanceSeconds: 0,
  });
  const self = await worker(t, person);
  expect((await myHourBank(self.ctx, {})).bank?.entries.map(entry => entry.kind)).toEqual(['expiry_payout', 'credit']);
});

it('uses an Absence reference in the atomic time-off contract; rejects missing balance and evidence', async () => {
  const { t, person } = await world();
  const date = day('2026-10-20');
  const request = { relationshipId: person.relationshipId, interval: { from: date, to: date }, seconds: 3600, sourceRef: `time_off:${newId()}` };
  const approve = defineCommand('test.approveBankAbsence', async ctx => hourBank.reserve(ctx, request));
  const cancel = defineCommand('test.cancelBankAbsence', async ctx => hourBank.release(ctx, { sourceRef: request.sourceRef }));
  await expect(approve(t.ctx, {})).rejects.toMatchObject({ code: 'domain_rule_violated' });
  expect(await cancel(t.ctx, {})).toBeNull();
  await grantFor(t, t, { capabilities: ['huvela.hour_bank.adjust'], dataClasses: ['time'] });
  await expect(postManualEntry(t.ctx, { relationshipId: person.relationshipId, kind: 'debit', seconds: 3600, reason: 'Correção' })).rejects.toMatchObject({ code: 'invalid_input' });
});

it('keeps only permitted debt, repays it before credit is available, and compensates the first expiry first', async () => {
  const { t, person } = await world();
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: ['huvela.time.treat'], dataClasses: ['time'] });
  const dayOf = (dayText: string, worked: number, deficit: number) => ({
    relationshipId: person.relationshipId, day: day(dayText), resultId: null, quantities: { deficit, early_leave: deficit },
    overtime: [{ kind: 'overtime_band_1', seconds: worked, night: false, destination: 'bank' as const }],
  });
  for (const date of ['2026-10-10', '2026-10-13']) {
    await requestTreatment(t.ctx, { relationshipId: person.relationshipId, day: day(date), operations: [],
      justifications: [{ deviation: 'early_leave', reasonCode: 'personal_matter', disposition: 'compensate_from_bank' }], reason: 'Compensação combinada' });
  }
  const sheet = { ...person, id: newId(), startsOn: day('2026-10-01'), endsOn: day('2026-10-31'), sheetVersion: 1, final: false };
  expect(await post(t.ctx, { sheet, days: [dayOf('2026-10-10', 0, 2700), dayOf('2026-10-11', 3600, 0), dayOf('2026-10-12', 3600, 0), dayOf('2026-10-13', 0, 2700)] })).toMatchObject({
    findings: [{ kind: 'bank_shortfall', seconds: 900 }], quantities: [{ kind: 'hour_bank_payout', seconds: 2700 }], balanceSeconds: 0,
  });
  expect(await hourBank.position(t.ctx, { relationshipId: person.relationshipId, date: day('2026-10-13') })).toMatchObject({
    posted: { debtSeconds: 0, balanceSeconds: 2700, lots: [{ remainingSeconds: 0 }, { remainingSeconds: 2700 }] },
  });
});

it('posts an evidenced entry through a second time administrator, warns at expiry, and preserves the uncovered Absence reference', async () => {
  const { t, person } = await world();
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: ['huvela.hour_bank.adjust', 'huvela.documents.manage'], dataClasses: ['time', 'employment'] });
  const second = await worker(t, await hire(t, { legalEntityId: person.legalEntityId }));
  second.session.grant('huvela.approvals.decide', 'huvela.time.treat', 'huvela.time.view');
  await grantReference(t, second, 'timeclock.time_administrator', [person.legalEntityId]);
  const document = await storeDocument(t.ctx, {
    type: 'employment_contract', relationshipId: person.relationshipId, dataClass: 'employment', title: 'Acordo', issue: true,
    file: { name: 'acordo.pdf', content: Buffer.from('%PDF-1.4\n% Acordo\n%%EOF\n').toString('base64') },
  });
  const body = { relationshipId: person.relationshipId, kind: 'credit', seconds: 3600, earnedOn: '2026-11-01', expiresOn: '2026-11-20', reason: 'Saldo conferido', documentId: document.id };
  const asked = await expectAuditEvent(t, { action: 'worktime.hour_bank.manual_requested' }, () => t.request<{ approvalCaseId: string; state: string }>(manualRoute, { method: 'POST', body }));
  expect(asked.body).toMatchObject({ approvalCaseId: expect.any(String), state: 'requested' });
  const caseId = Id.parse(asked.body.approvalCaseId);
  await expect(decideCase(t.ctx, { caseId, outcome: 'approved' })).rejects.toMatchObject({ code: 'no_access' });
  await expectAuditEvent(second, { action: 'worktime.hour_bank.manual_applied' }, () => decideCase(second.ctx, { caseId, outcome: 'approved' }));
  const self = await worker(t, person);
  await runDue(t.ctx);
  expect((await myNotifications(self.ctx, {})).items).toContainEqual(expect.objectContaining({ type: 'worktime.lot_expiring', params: expect.objectContaining({ minutes: 60 }) }));

  const date = day('2026-11-17');
  const key = { relationshipId: person.relationshipId, date };
  const sourceRef = `time_off:${newId()}`;
  const request = { relationshipId: person.relationshipId, interval: { from: date, to: date }, seconds: 3600, sourceRef };
  await expectAuditEvent(t, { action: 'worktime.hour_bank.reserved' }, () => hourBank.reserve(t.ctx, request));
  expect((await hourBank.position(t.ctx, key)).availableSeconds).toBe(0);
  await expect(hourBank.reserve(t.ctx, { ...request, sourceRef: `time_off:${newId()}` })).rejects.toMatchObject({ code: 'domain_rule_violated' });
  await expectAuditEvent(t, { action: 'worktime.hour_bank.released' }, () => hourBank.release(t.ctx, { sourceRef }));
  expect((await hourBank.position(t.ctx, key)).availableSeconds).toBe(3600);
  const scheduled = { relationshipId: person.relationshipId, bankRef: 'employer-day', intervals: [{ date,
    dayPart: 'interval' as const, startTime: LocalTime.parse('08:00'), endTime: LocalTime.parse('09:00'),
  }] };
  const off = await recordCompensatory(t.ctx, scheduled);
  expect((await hourBank.position(t.ctx, key)).reservations).toContainEqual(expect.objectContaining({ sourceRef: off.absenceIds[0], state: 'active', seconds: 3600 }));
  await expect(recordCompensatory(t.ctx, { ...scheduled, bankRef: 'second-employer-day', intervals: [{ ...scheduled.intervals[0]!, date: day('2026-11-18') }] })).rejects.toMatchObject({ code: 'domain_rule_violated' });
  expect(await cancelCompensatory(t.ctx, { bankRef: scheduled.bankRef, reason: 'Mudança de escala' })).toMatchObject({ cancelled: 1 });
  expect((await hourBank.position(t.ctx, key)).availableSeconds).toBe(3600);
  await hourBank.reserve(t.ctx, request);

  const reverse = await t.request<{ approvalCaseId: string }>(manualRoute, { method: 'POST', body: { ...body, kind: 'reversal', reversesEntryId: (await myHourBank(self.ctx, {})).bank?.entries[0]?.id } });
  await decideCase(second.ctx, { caseId: Id.parse(reverse.body.approvalCaseId), outcome: 'approved' });
  const sheet = { ...person, id: newId(), startsOn: date, endsOn: date, sheetVersion: 1, final: false };
  expect(await statement(t.ctx, { sheet, findings: [] })).toMatchObject({ reservations: [{ sourceRef, seconds: 3600, state: 'active', uncoveredSeconds: 0 }] });
  const posted = await post(t.ctx, { sheet, days: [] });
  expect(posted).toMatchObject({ findings: [{ kind: 'reservation_uncovered', sourceRef, seconds: 3600 }] });
  expect(await statement(t.ctx, { sheet, findings: posted?.findings ?? [] })).toMatchObject({ reservations: [{ sourceRef, seconds: 3600, state: 'consumed', uncoveredSeconds: 3600 }] });
});
