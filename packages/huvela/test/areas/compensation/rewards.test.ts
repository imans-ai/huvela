import { afterEach, describe, expect, it } from 'vitest';
import route from '../../../server/api/huvela/ui/compensation/me/rewards.get';
import { myTotalReward } from '../../../server/areas/compensation';
import { registerBenefitCost, registerRewardPay } from '../../../server/areas/compensation/ports';
import { register } from '../../../server/composition/compensation/rewards';
import { privacy } from '../../../server/areas/compensation/variable/privacy';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { LocalDate } from '../../../server/kernel/time';
import { type TestContext, createTestContext, describeAccessCases, linkFor, testLegalEntities } from '../../support';
import { element, hire, registerPayDefaults, world } from '../pay/records-world';

register();
registerProcessingDeclarations(privacy.map(declaration => ({ module: 'compensation', declaration })));
registerPayDefaults();
const start = LocalDate.parse('2024-01-02');
const restore: (() => void)[] = [];
afterEach(() => restore.splice(0).reverse().forEach(undo => undo()));

function pay() {
  restore.push(registerRewardPay(async (_ctx, { relationshipIds }) => new Map(relationshipIds.map(id => [id, {
    base: { amount: '1234.56', currency: 'EUR', unit: 'monthly' },
    fixed: [{ name: 'Shift premium', amount: '10.01', currency: 'EUR', unit: 'monthly' }],
    fixedKnown: true,
  }]))));
}

async function subject(t: TestContext, from = start, end?: LocalDate) {
  const [legalEntityId] = await testLegalEntities(t, 1);
  return t.people.addRelationship({ name: 'Fictional worker', legalEntityId: legalEntityId!, start: from, ...(end ? { end } : {}) });
}

describe('My Total Reward Statement', () => {
  it('reads actual Pay facts and values an illustrative Brazilian monthly package', async () => {
    const { t, br } = await world();
    const elementId = await element(t, 'function_premium');
    const own = await hire(t, {
      legalEntityId: br,
      start,
      facts: { 'pay.recurring': { elements: [{ elementId, terms: { kind: 'rate_of_base', rate: '0.40' } }] } },
    });
    const worker = await t.asUser({ id: 'reward-worker' }, { permissions: ['huvela.total_reward.view_own', 'huvela.compensation.read'] });
    await linkFor(t, worker, own.personId);
    const statement = await myTotalReward(worker.ctx, {});
    expect(statement.rows).toEqual([expect.objectContaining({
      relationshipId: own.id,
      benefits: 'known',
      contractualComplete: true,
      lines: [
        { kind: 'base', amount: '42000.00', currency: 'BRL', source: 'contract' },
        { kind: 'thirteenth', amount: '3500.00', currency: 'BRL', source: 'estimated' },
        { kind: 'vacation_premium', amount: '1166.67', currency: 'BRL', source: 'estimated' },
        expect.objectContaining({ kind: 'fixed', amount: '16800.00', currency: 'BRL', source: 'contract' }),
      ],
    })]);
  });

  it('does not return the statement without the Compensation data class', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const own = await subject(t);
    const worker = await t.asUser({ id: 'reward-no-class' }, { permissions: ['huvela.total_reward.view_own'] });
    await linkFor(t, worker, own.personId);
    pay();
    expect((await myTotalReward(worker.ctx, {})).rows).toEqual([]);
  });

  it.each(['known', 'unsupported', 'no_benefits'] as const)('shows contractual pay first when benefits are %s', async (state) => {
    const t = await createTestContext({ permissions: 'all' });
    const own = await subject(t);
    const other = await subject(t);
    await linkFor(t, t, own.personId);
    pay();
    if (state === 'unsupported') {
      restore.push(registerBenefitCost(async () => ({ status: 'unsupported' })));
    }
    else {
      restore.push(registerBenefitCost(async (_ctx, { relationshipId }) => {
        expect(relationshipId).toBe(own.relationshipId);
        return { status: 'known', lines: state === 'known' ? [{ name: 'Meal benefit', amount: '319.01', currency: 'EUR', source: 'estimated' }] : [] };
      }));
    }
    const view = await myTotalReward(t.ctx, {});
    expect(view.rows.map(row => row.relationshipId)).toEqual([own.relationshipId]);
    expect(view.rows.map(row => row.relationshipId)).not.toContain(other.relationshipId);
    expect(view.rows[0]?.benefits).toBe(state === 'unsupported' ? 'unsupported' : 'known');
    expect(view.rows[0]?.lines.map(({ kind, amount, source }) => ({ kind, amount, source }))).toEqual([
      { kind: 'base', amount: '14814.72', source: 'contract' },
      { kind: 'fixed', amount: '120.12', source: 'contract' },
      ...(state === 'known' ? [{ kind: 'benefit', amount: '319.01', source: 'estimated' }] : []),
    ]);
  });

  it.each([
    [start, LocalDate.parse('2024-02-01')],
    [LocalDate.parse('2030-01-01'), undefined],
  ])('refuses non-worker Actor Stages', async (from, end) => {
    const t = await createTestContext({ permissions: 'all' });
    const own = await subject(t, from, end);
    await linkFor(t, t, own.personId);
    await expect(myTotalReward(t.ctx, {})).rejects.toMatchObject({ code: 'no_access' });
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/compensation/me/rewards',
  route,
  arrange: async (t) => {
    await linkFor(t, t, (await subject(t)).personId);
    pay();
    return {};
  },
  anotherOrganization: response => expect(response).toMatchObject({ status: 200, body: { rows: [] } }),
  selfOnly: {
    capability: 'huvela.total_reward.view_own',
    expect: 'absent',
    arrange: async (_t, own) => {
      pay();
      return { request: {}, markers: [own.relationshipId, '14814.72'] };
    },
  },
});
