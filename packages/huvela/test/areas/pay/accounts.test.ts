/**
 * Operation group `accounts` of the `pay` area through the entry point: a worker asks for their pay
 * to go to a new account, checked by the Brazil pack's scheme; HR asks on their behalf with a note;
 * the change is decided through the Approval Case `pay.account_change` by a holder of its step who
 * is neither the worker nor the requester, with a verification note; the destination is written as
 * the approval's effect. Typed refusals, audit events, a version conflict and the access cases as
 * data.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PAYROLL_APPROVER_PROFILE, accountRequests, decideAccountChange, myPayRecords, paymentDestination, requestAccountChange, withdrawAccountChange } from '../../../server/areas/pay';
import accountsRoute from '../../../server/api/huvela/ui/pay/accounts.get';
import myRecordsRoute from '../../../server/api/huvela/ui/pay/me/records.get';
import { decideCase, pendingApprovals } from '../../../server/kernel/approvals';
import { type TestContext, auditEventsOf, describeAccessCases } from '../../support';
import { day, hire, holder, registerPayDefaults, world, worker } from './records-world';

beforeAll(() => {
  registerPayDefaults();
});

afterAll(() => {
  vi.restoreAllMocks();
});

const WORKER = ['huvela.pay.request_account', 'huvela.pay.view_own', 'huvela.payroll_financial.read'];
const APPROVER = ['huvela.approvals.decide', 'huvela.pay.decide_account', 'huvela.pay.view', 'huvela.payroll_financial.read'];
const BANK = { bankCode: '999', branch: '0001', account: '12345678', checkDigit: '9', accountType: 'checking' };

const actions = async (t: TestContext) => (await auditEventsOf(t)).map(event => event.action);

describe('a payment account change is decided by someone else than the requester', () => {
  it('the worker asks, cannot decide their own; a payroll approver approves with a verification note and the destination is written', async () => {
    const { t, br } = await world();
    const hired = await hire(t, { legalEntityId: br, start: '2025-01-02' });
    const me = await worker(t, hired, 'operator', WORKER);
    const approver = await holder(t, { id: 'approver', profile: PAYROLL_APPROVER_PROFILE, legalEntityId: br, permissions: APPROVER });

    await expect(requestAccountChange(me.ctx, { relationshipId: hired.id, scheme: 'br_bank', details: BANK, holderConfirmed: false }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'holder_not_confirmed' } });
    await expect(requestAccountChange(me.ctx, { relationshipId: hired.id, scheme: 'br_bank', details: { ...BANK, bankCode: '12' }, holderConfirmed: true }))
      .rejects.toMatchObject({ code: 'invalid_input' });
    await expect(requestAccountChange(me.ctx, { relationshipId: hired.id, scheme: 'iban', details: { iban: 'PT50000201231234567890154' }, holderConfirmed: true }))
      .rejects.toMatchObject({ details: { rule: 'scheme' } });

    const asked = await requestAccountChange(me.ctx, { relationshipId: hired.id, scheme: 'br_bank', details: BANK, holderConfirmed: true });
    expect(asked).toMatchObject({ state: 'pending', onBehalf: false, yours: true, scheme: 'br_bank' });
    expect(asked.masked).not.toContain('12345678');
    await expect(requestAccountChange(me.ctx, { relationshipId: hired.id, scheme: 'br_pix', details: { keyKind: 'email', key: 'eu@exemplo.example' }, holderConfirmed: true }))
      .rejects.toMatchObject({ details: { rule: 'request_pending' } });

    await expect(decideAccountChange(me.ctx, { requestId: asked.id, outcome: 'approved', verificationNote: 'Eu mesmo' }, { expectedVersion: asked.version }))
      .rejects.toMatchObject({ code: 'no_access', details: { rule: 'own_account' } });
    await expect(decideAccountChange(approver.ctx, { requestId: asked.id, outcome: 'approved' }, { expectedVersion: asked.version }))
      .rejects.toMatchObject({ details: { rule: 'verification_required' } });
    await expect(decideAccountChange(approver.ctx, { requestId: asked.id, outcome: 'approved', verificationNote: 'Conferido' }, { expectedVersion: asked.version + 5 }))
      .rejects.toMatchObject({ code: 'version_conflict' });
    expect(await paymentDestination(t.ctx, { relationshipIds: [hired.id], date: day('2026-11-14') })).toEqual(new Map());

    const queue = await accountRequests(approver.ctx, { state: 'pending' });
    expect(queue.find(item => item.id === asked.id)).toMatchObject({ waitingForYou: true, yours: false });
    const [step] = await pendingApprovals(approver.ctx, {});
    expect(step).toBeDefined();
    await expect(decideCase(approver.ctx, { caseId: step!.caseId, outcome: 'approved' }, { expectedVersion: step!.version }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'verification_required' } });
    const decided = await decideAccountChange(approver.ctx, { requestId: asked.id, outcome: 'approved', verificationNote: 'Conferido com o trabalhador por telefone.' }, { expectedVersion: asked.version });
    expect(decided.state).toBe('approved');
    const destination = (await paymentDestination(t.ctx, { relationshipIds: [hired.id], date: day('2026-11-14') })).get(hired.id);
    expect(destination).toMatchObject({ scheme: 'br_bank', from: '2026-11-14', details: expect.objectContaining({ account: '12345678' }) });
    const own = await myPayRecords(me.ctx, {});
    expect(own.payment.relationships[0]?.destination).toMatchObject({ scheme: 'br_bank', masked: destination!.masked });
    expect(await actions(t)).toEqual(expect.arrayContaining(['pay.account_request.filed', 'pay.account_request.verified', 'pay.account_request.approved']));
  });

  it('HR asks on the worker\'s behalf with a note, may not decide its own request, and may withdraw it; a refusal needs a reason', async () => {
    const { t, br } = await world();
    const hired = await hire(t, { legalEntityId: br, start: '2025-01-02' });
    const approver = await holder(t, { id: 'approver-2', profile: PAYROLL_APPROVER_PROFILE, legalEntityId: br, permissions: APPROVER });
    const pix = { keyKind: 'email', key: 'trabalhadora@exemplo.example' };

    await expect(requestAccountChange(t.ctx, { relationshipId: hired.id, scheme: 'br_pix', details: pix, holderConfirmed: true }))
      .rejects.toMatchObject({ details: { rule: 'note_required' } });
    const asked = await requestAccountChange(t.ctx, { relationshipId: hired.id, scheme: 'br_pix', details: pix, holderConfirmed: true, note: 'Pedido presencial no RH com documento.' });
    expect(asked).toMatchObject({ onBehalf: true, masked: 'Pix t•••@exemplo.example' });
    await expect(decideAccountChange(t.ctx, { requestId: asked.id, outcome: 'approved', verificationNote: 'x' }, { expectedVersion: asked.version }))
      .rejects.toMatchObject({ code: 'no_access', details: { rule: 'own_request' } });
    await expect(withdrawAccountChange(approver.ctx, { requestId: asked.id }, { expectedVersion: asked.version }))
      .rejects.toMatchObject({ details: { rule: 'not_the_requester' } });
    const withdrawn = await withdrawAccountChange(t.ctx, { requestId: asked.id }, { expectedVersion: asked.version });
    expect(withdrawn.state).toBe('withdrawn');

    const again = await requestAccountChange(t.ctx, { relationshipId: hired.id, scheme: 'br_pix', details: pix, holderConfirmed: true, note: 'Segundo pedido presencial.' });
    await expect(decideAccountChange(approver.ctx, { requestId: again.id, outcome: 'rejected' }, { expectedVersion: again.version }))
      .rejects.toMatchObject({ details: { rule: 'comment_required' } });
    const refused = await decideAccountChange(approver.ctx, { requestId: again.id, outcome: 'rejected', comment: 'A chave não está no nome da trabalhadora.' }, { expectedVersion: again.version });
    expect(refused.state).toBe('refused');
    expect(await paymentDestination(t.ctx, { relationshipIds: [hired.id], date: day('2026-11-14') })).toEqual(new Map());
    expect(await actions(t)).toEqual(expect.arrayContaining(['pay.account_request.withdrawn', 'pay.account_request.refused']));
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/pay/accounts',
  route: accountsRoute,
  arrange: async () => ({ method: 'GET' }),
  anotherOrganization: response => expect(response.body).toEqual([]),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/pay/me/records',
  route: myRecordsRoute,
  arrange: async () => ({ method: 'GET' }),
  anotherOrganization: response => expect(response.body).toMatchObject({ linked: false, recurring: [], payment: { relationships: [], requests: [] } }),
});
