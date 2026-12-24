import { expect, it } from 'vitest';
import { createProfile, grantAccess } from '../../../server/kernel/access';
import { freezeOfficialFigure, officialFigure, openResult, registerOfficialFigure } from '../../../server/kernel/analytics';
import { LocalDate } from '../../../server/kernel/time';
import { accessAdministrator, createTestContext, seen } from '../../support';

it('requires the owner capability and one Grant over the whole scope, then freezes the owner reading', async () => {
  const t = await createTestContext({ permissions: 'all' });
  const admin = await accessAdministrator(t);
  const reader = await t.asUser({ id: 'figure-reader' }, { permissions: ['huvela.insights.view', 'huvela.pay_equity.run'] });
  const other = await t.asUser({ id: 'without-figure-permission' }, { permissions: ['huvela.insights.view'] });
  await seen(reader);
  await seen(other);
  const code = 'compensation.test_figure';
  let count = 7;
  const unregister = registerOfficialFigure({
    code, scopeKind: 'organization', capability: 'huvela.pay_equity.run', legalBasis: 'Fictional rule',
    applicability: async () => true,
    read: async () => ({ status: 'available', facts: { count } }),
    ownerRoute: () => '/huvela/compensation/equity/reports',
  });
  try {
    const input = { code, scope: { kind: 'organization' } as const, date: LocalDate.parse('2026-08-31') };
    const profile = await createProfile(admin.ctx, { name: 'Report reader', capabilities: ['huvela.pay_equity.run'], dataClasses: ['directory'] });
    await expect(officialFigure(reader.ctx, input)).rejects.toMatchObject({ code: 'no_access' });
    for (const userId of ['figure-reader', 'without-figure-permission']) {
      await grantAccess(admin.ctx, { userId, profileId: profile.id, legalEntityIds: null, unitIds: null, justification: 'Figure fixture', reason: 'Test access' });
    }
    await expect(officialFigure(other.ctx, input)).rejects.toMatchObject({ code: 'no_access' });
    const frozen = await freezeOfficialFigure(reader.ctx, input);
    count = 9;
    expect(await officialFigure(reader.ctx, input)).toMatchObject({ memory: { facts: { count: 9 } } });
    expect(await openResult(reader.ctx, frozen.id)).toMatchObject({ kind: 'official_figure', officialFigure: { memory: { facts: { count: 7 } } } });
    await expect(openResult(other.ctx, frozen.id)).rejects.toMatchObject({ code: 'no_access' });
  }
  finally {
    unregister();
  }
});
