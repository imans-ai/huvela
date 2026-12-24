import { expect, it } from 'vitest';
import { myEquipment } from '../../../server/areas/assets';
import { defaults as assetsDefaults } from '../../../server/areas/assets/defaults';
import { demo as equipment } from '../../../server/areas/assets/equipment/demo';
import { defaults as peopleDefaults } from '../../../server/areas/people/defaults';
import { demo as persons } from '../../../server/areas/people/identity/persons/demo';
import { demo as chains } from '../../../server/areas/people/relationships/chains/demo';
import { demo as relationships } from '../../../server/areas/people/relationships/core/demo';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { bindStory } from '../../../server/demo/domain/story';
import { loadDemo } from '../../../server/demo/runner';
import { demoSeeds } from '../../../server/demo/seeds';
import { story } from '../../../server/demo/story';
import { linkPerson } from '../../../server/kernel/access';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { acceptanceStatus, getDocument, pendingAcceptances, readLink } from '../../../server/kernel/documents';
import { defaults as documentsDefaults } from '../../../server/kernel/documents/defaults';
import { createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerDefaults } from '../../../server/kernel/seeding';
import { type TestContext, auditEventsOf, createTestContext, seen } from '../../support';

registerDefaults('access', accessDefaults);
registerDefaults('assets', assetsDefaults);
registerDefaults('documents', documentsDefaults);
registerDefaults('people', peopleDefaults);

function withCast(t: TestContext) {
  const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
  return createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
}

it('seeds issued terms and return receipts through the demo loader without a Grant', async () => {
  const loader = await createTestContext({ permissions: [] });
  // Equipment resolves holders through People; load only the prerequisites for these relationships.
  const seeds = demoSeeds.map((entry) => {
    if (entry.module === 'assets') return { module: 'assets', demo: { ...equipment, dependsOn: ['people'] } };
    if (entry.module === 'people') return {
      module: 'people',
      demo: {
        dependsOn: ['org'],
        async seed(...args: Parameters<typeof equipment.seed>) {
          await persons.seed(...args);
          await relationships.seed(...args);
          await chains.seed(...args);
        },
      },
    };
    return ['structure', 'org'].includes(entry.module) ? entry : { ...entry, demo: null };
  });
  const loaded = await loadDemo(withCast(loader), { seeds });
  expect(loaded.status).toBe('loaded');
  if (loaded.status !== 'loaded') throw new Error('Expected the demo to load');
  const cast = bindStory(story, { organizationId: loader.organization.id, anchor: loaded.anchor });
  const admin = await loader.asUser({ id: 'link-admin' }, { permissions: ['huvela.access.manage'] });
  const worker = async (slug: string) => {
    const user = await loader.asUser({ id: `demo-reader:${slug}` }, { permissions: ['huvela.self.use'] });
    await seen(user);
    await linkPerson(withCast(admin), { userId: user.session.user.id, personId: cast.relationship(`relationship:${slug}`).personId });
    return withCast(user);
  };

  const analyst = await worker('hr-analyst');
  const signed = (await myEquipment(analyst, {})).holding.find(item => item.tag === 'NB-0003')?.term;
  expect(signed).toMatchObject({ state: 'settled', documentId: expect.any(String), signedDocumentId: expect.any(String) });
  expect(await acceptanceStatus(analyst, { requestId: signed!.requestId! })).toMatchObject({ state: 'accepted', acceptanceId: expect.any(String) });

  const developer = await worker('developer');
  const held = (await myEquipment(developer, {})).holding;
  const pending = held.find(item => item.tag === 'NB-0001')?.term;
  expect(pending).toMatchObject({ state: 'pending', documentId: expect.any(String), requestId: expect.any(String) });
  expect(held.find(item => item.tag === 'MN-0001')?.term).toEqual(pending);
  expect(await pendingAcceptances(developer, {})).toEqual(expect.arrayContaining([expect.objectContaining({ id: pending!.requestId })]));
  const term = await getDocument(developer, { id: pending!.documentId! });
  expect(term.current).toMatchObject({ mediaType: 'text/html', state: 'issued' });
  expect(await readLink(developer, { versionId: term.current!.id })).toMatchObject({ disposition: 'attachment' });
  await expect(readLink(analyst, { versionId: term.current!.id })).rejects.toMatchObject({ code: 'not_found' });

  for (const [slug, tag] of [['quality-analyst', 'NB-0102'], ['terminated-sales-representative', 'CL-0003']] as const) {
    const holder = await worker(slug);
    const returned = (await myEquipment(holder, {})).returned.find(item => item.tag === tag);
    expect(returned?.receiptDocumentId).toEqual(expect.any(String));
    const receipt = await getDocument(holder, { id: returned!.receiptDocumentId! });
    const relationship = cast.relationship(`relationship:${slug}`);
    expect(receipt).toMatchObject({ type: 'assets_return_receipt', personId: relationship.personId, relationshipId: relationship.id, legalEntityId: relationship.legalEntityId });
    expect(receipt.current).toMatchObject({ mediaType: 'text/html', state: 'issued' });
    expect(await readLink(holder, { versionId: receipt.current!.id })).toMatchObject({ disposition: 'attachment' });
    await expect(readLink(developer, { versionId: receipt.current!.id })).rejects.toMatchObject({ code: 'not_found' });
  }

  const other = await loader.otherOrganization({ permissions: 'all' });
  await expect(readLink(other.ctx, { versionId: term.current!.id })).rejects.toMatchObject({ code: 'not_found' });
  expect((await auditEventsOf(loader)).map(event => event.action)).toEqual(expect.arrayContaining([
    'assets.delivery.recorded', 'assets.return.recorded', 'documents.document.stored',
    'documents.acceptance.requested', 'documents.acceptance.recorded_on_behalf',
  ]));
}, 120_000);
