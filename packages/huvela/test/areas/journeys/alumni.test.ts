import { expect, it } from 'vitest';
import { alumni, board, enrol, exportAlumni, formerPortal, withdraw } from '../../../server/areas/journeys';
import { defaults } from '../../../server/areas/journeys/defaults';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { defaults as documentsDefaults } from '../../../server/kernel/documents/defaults';
import { acceptDocument, acceptanceToShow, requestAcceptance, storeDocument } from '../../../server/kernel/documents';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import { createTestContext, grantFor, linkFor, testLegalEntities } from '../../support';

registerDefaults('access', accessDefaults);
registerDefaults('documents', documentsDefaults);
registerDefaults('journeys', defaults!);

it('requires the former worker’s consent, scopes the export, and disposes of the membership on withdrawal', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: ['huvela.alumni.manage', 'huvela.documents.manage', 'huvela.documents.view'], classes: ['employment', 'personal_identity'] });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const ana = t.people.addRelationship({ name: 'Ana', legalEntityId: legalEntityId!, start: LocalDate.parse('2020-01-01'), end: LocalDate.parse('2026-10-01') });
  const former = await t.asUser({ id: 'former', name: 'Ana' }, { permissions: ['huvela.alumni.participate', 'huvela.self.use', 'huvela.journeys.view'] });
  await linkFor(t, former, ana.personId);
  const terms = await storeDocument(t.ctx, {
    type: 'alumni_terms', relationshipId: ana.relationshipId, dataClass: 'employment', title: 'Alumni terms',
    file: { name: 'terms.html', bytes: new TextEncoder().encode('<p>I agree to receive news.</p>'), generated: 'text/html' },
  });
  const request = await requestAcceptance(t.ctx, { documentId: terms.id, personId: ana.personId, level: 'simple_signature' });
  const input = { requestId: request.id, email: 'ana@example.test', interests: ['news'] as const };
  await expect(enrol(former.ctx, input)).rejects.toMatchObject({ code: 'domain_rule_violated' });
  const { contentHash } = await acceptanceToShow(former.ctx, { requestId: request.id });
  await acceptDocument(former.ctx, { requestId: request.id, contentHash, confirmed: true });
  await enrol(former.ctx, input);
  expect(await alumni(t.ctx, { interest: 'news' })).toMatchObject([{ email: 'ana@example.test', interests: ['news'] }]);
  expect(await exportAlumni(t.ctx, { reason: 'Approved alumni newsletter' })).toMatchObject([{ email: 'ana@example.test' }]);
  await expect(alumni(former.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
  await expect(board(former.ctx, {})).rejects.toMatchObject({ code: 'no_access' });
  const own = await formerPortal(former.ctx, {});
  expect(own.membership).toMatchObject({ email: 'ana@example.test' });
  await withdraw(former.ctx, {}, { expectedVersion: own.membership!.version });
  expect(await alumni(t.ctx, {})).toEqual([]);
  expect((await formerPortal(former.ctx, {})).membership).toBeNull();
  await expect(enrol(former.ctx, input)).rejects.toMatchObject({ code: 'domain_rule_violated' });
});
