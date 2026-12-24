import { expect, it } from 'vitest';
import { internalEligibility, saveEligibilityRules } from '../../../server/areas/career';
import { registerEligibilitySource } from '../../../server/areas/career/ports';
import { register } from '../../../server/composition/career/eligibility';
import { newId } from '../../../server/kernel/ids';
import { LocalDate } from '../../../server/kernel/time';
import { createTestContext, expectAuditEvent, linkFor, testLegalEntities } from '../../support';

register();

it('keeps visible unmet Postings discoverable and hides unavailable ones', async () => {
  const t = await createTestContext({ permissions: 'all' });
  const [entity] = await testLegalEntities(t, 1);
  const date = LocalDate.parse('2026-11-14');
  const worker = t.people.addRelationship({ name: 'Ana Luz', legalEntityId: entity!, start: LocalDate.parse('2026-09-01') });
  const self = await t.asUser({ id: 'worker' }, { permissions: 'all' });
  await linkFor(t, self, worker.personId);
  const postingId = newId();
  const restore = registerEligibilitySource({
    async posting(_ctx, id) { return id === postingId ? { legalEntityId: entity!, relationshipIds: [worker.relationshipId] } : null; },
    async employment() { return { jobFrom: null, trialOver: null, underNotice: null }; },
  });
  try {
    const input = { postingId, relationshipId: worker.relationshipId, date };
    expect(await internalEligibility(self.ctx, input)).toMatchObject({ status: 'eligible' });
    await expectAuditEvent(t, { action: 'career.eligibility_rule.saved' }, () => saveEligibilityRules(t.ctx, { rules: [{ kind: 'organization_months', months: 6 }] }));
    expect(await internalEligibility(self.ctx, input)).toMatchObject({ status: 'not_eligible', reason: 'huvela.career_eligibility.no.organization_months', exceptionPath: expect.stringContaining(postingId) });
    expect(await internalEligibility(self.ctx, { ...input, postingId: newId() })).toEqual({ status: 'hidden' });
  }
  finally { restore(); }
});
