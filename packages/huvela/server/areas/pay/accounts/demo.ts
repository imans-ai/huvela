/**
 * Operation group `accounts`'s part of the `pay` area's demo: the employee persona's payment
 * account, through the entry point as the people concerned would do it:
 *
 * - the operator asks for their salary to go to a bank account, and the payroll approver, who is
 *   neither the worker nor the requester, approves it with a verification note;
 * - the operator then asks to move it to a Pix key, and that request waits in the approver's Inbox.
 *
 * Every bank code, account number and key is fictional. In a load without the personas (a test over
 * a fake people port), or whose payroll approver holds no Grant, nothing is recorded.
 */
import type { PermissionCode } from '@imans/app-kit';
import { type DemoStory, asPersona } from '../../../demo';
import { myAccess } from '../../../kernel/access';
import type { CommandContext } from '../../../kernel/http';
import { decideAccountChange, requestAccountChange } from './accounts';

const WORKER: readonly PermissionCode[] = ['huvela.pay.request_account', 'huvela.pay.view_own', 'huvela.payroll_financial.read'];
const APPROVER: readonly PermissionCode[] = ['huvela.pay.decide_account', 'huvela.pay.view', 'huvela.payroll_financial.read'];

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const operator = story.relationship(story.persona('employee').relationshipKey);
    // Nobody could decide a request in a load whose payroll approver holds no Grant (no payroll reference defaults).
    const decidable = await asPersona(ctx, { story, persona: 'payroll_approver', permissions: APPROVER }, async as => (await myAccess(as, {})).grants.length > 0);
    if (!decidable) return;
    const first = await asPersona(ctx, { story, persona: 'employee', permissions: WORKER }, as => requestAccountChange(as, {
      id: story.id('pay-accounts:first'),
      relationshipId: operator.id,
      scheme: 'br_bank',
      details: { bankCode: '999', branch: '0001', account: '12345678', checkDigit: '9', accountType: 'checking' },
      holderConfirmed: true,
    }));
    if (!first) return;
    await asPersona(ctx, { story, persona: 'payroll_approver', permissions: APPROVER }, as => decideAccountChange(as, {
      requestId: first.id,
      outcome: 'approved',
      verificationNote: 'Conferido com o trabalhador por telefone e pelo comprovante de titularidade (demonstração).',
    }, { expectedVersion: first.version }));
    await asPersona(ctx, { story, persona: 'employee', permissions: WORKER }, as => requestAccountChange(as, {
      id: story.id('pay-accounts:pix'),
      relationshipId: operator.id,
      scheme: 'br_pix',
      details: { keyKind: 'random', key: '0f8e2a3c-6b1d-4e7a-9c5f-1a2b3c4d5e6f' },
      holderConfirmed: true,
    }));
  },
};
