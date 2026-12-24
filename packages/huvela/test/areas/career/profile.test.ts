import { describe, expect, it } from 'vitest';
import { myCareer, profile, saveProfile, share, teamCareer } from '../../../server/areas/career';
import { register } from '../../../server/composition/career/profile';
import { createTestContext, expectAuditEvent, grantFor, linkFor, testLegalEntities } from '../../support';
import { LocalDate } from '../../../server/kernel/time';

register();

describe('Career Profile', () => {
  it('returns only current direct reports and the parts shared with their manager', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const [legalEntityId] = await testLegalEntities(t, 1);
    const start = LocalDate.parse('2024-01-01');
    const lead = t.people.addRelationship({ name: 'Manager', legalEntityId: legalEntityId!, start });
    const worker = t.people.addRelationship({ name: 'Direct report', legalEntityId: legalEntityId!, start, managerId: lead.relationshipId });
    const indirect = t.people.addRelationship({ name: 'Indirect report', legalEntityId: legalEntityId!, start, managerId: worker.relationshipId });
    await linkFor(t, t, lead.personId);
    await grantFor(t, t, { capabilities: ['huvela.career.team'], dataClasses: ['development'] });
    const self = await t.asUser({ id: 'direct-report' }, { permissions: ['huvela.career.self'] });
    await linkFor(t, self, worker.personId);
    await saveProfile(self.ctx, { relationshipId: worker.relationshipId, aspiration: 'Teach quality basics', mobility: { relocation: 'no' } });
    expect(await teamCareer(t.ctx, {})).toMatchObject({ reports: [{ relationshipId: worker.relationshipId }], selected: { shared: null } });
    await share(self.ctx, { relationshipId: worker.relationshipId, audience: 'manager', part: 'aspiration', enabled: true });
    const view = await teamCareer(t.ctx, {});
    expect(view.selected?.shared).toMatchObject({ aspiration: 'Teach quality basics' });
    expect(view.selected?.shared).not.toHaveProperty('mobility');
    await expect(teamCareer(t.ctx, { relationshipId: indirect.relationshipId })).rejects.toMatchObject({ code: 'no_access' });
    await expect(teamCareer(self.ctx, {})).rejects.toMatchObject({ code: 'no_access' });
  });

  it('keeps a revision and releases only the selected part to HR', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const [legalEntityId] = await testLegalEntities(t, 1);
    const worker = t.people.addRelationship({ name: 'Ana Luz', legalEntityId: legalEntityId!, start: LocalDate.parse('2024-01-01') });
    const self = await t.asUser({ id: 'worker' }, { permissions: 'all' });
    await linkFor(t, self, worker.personId);
    await grantFor(t, t, { capabilities: ['huvela.career.view'], dataClasses: ['development'] });
    const saved = await expectAuditEvent(t, { action: 'career.profile.saved' }, () => saveProfile(self.ctx, {
      relationshipId: worker.relationshipId, aspiration: 'Lead a quality team', mobility: { relocation: 'no', openToOpportunities: true },
    }));
    expect(await profile(t.ctx, { personId: worker.personId })).toBeNull();
    await share(self.ctx, { relationshipId: worker.relationshipId, audience: 'hr', part: 'aspiration', enabled: true }, { expectedVersion: saved.version });
    expect(await profile(t.ctx, { personId: worker.personId })).toMatchObject({ aspiration: 'Lead a quality team' });
    expect(await profile(t.ctx, { personId: worker.personId })).not.toHaveProperty('mobility');
    await expect(saveProfile(self.ctx, { relationshipId: worker.relationshipId, aspiration: 'Quality specialist' }, { expectedVersion: saved.version }))
      .rejects.toMatchObject({ code: 'version_conflict' });
    expect(await myCareer(self.ctx, {})).toMatchObject({ profile: { version: 2, mobility: { relocation: 'no' } } });
  });
});
