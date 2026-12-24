/**
 * Who sees what of a leave (ADR 0032, ADR 0152), as data: the clinical record is read only under a
 * Grant carrying `health_clinical` with the certificate capability (the Designated Reviewer); a
 * manager sees no health case; HR without `health_occupational` sees no case either; the person
 * sees their own certificate. Then the shared access cases of the routes.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import certificatesRoute from '../../../server/api/huvela/ui/time-off/certificates.get';
import formalitiesRoute from '../../../server/api/huvela/ui/time-off/formalities.get';
import leavesRoute from '../../../server/api/huvela/ui/time-off/leaves.get';
import {
  certificateQueue, leaveCases, leaveDetail, linkContinuation, myLeaves, openCertificateFile, recordAbsence, submitMyCertificate,
} from '../../../server/areas/time-off';
import { HuvelaError } from '../../../server/kernel/errors';
import type { Id } from '../../../server/kernel/ids';
import { drainOutbox } from '../../../server/kernel/outbox';
import { type TestContext, describeAccessCases, grantFor, linkFor, testLegalEntities } from '../../support';
import { CERTIFICATES, type LeavesWorld, MANAGE, PHOTO, REQUEST, VIEW, day, designatedReviewer, leavesWorld, sessionOf } from './leaves-world';

type Viewer = 'hr' | 'hr_time_only' | 'manager' | 'reviewer' | 'self' | 'self_plain' | 'colleague';

type Outcome = 'shown' | 'hidden' | 'refused';

/** What each viewer gets about the worker's sickness and its certificate. */
interface Expected {
  /** The case on the leaves page. */
  readonly cases: Outcome;
  /** The leave panel of the absence, with the Benefit Case in it. */
  readonly benefitCase: Outcome;
  /** The clinical record on the panel. */
  readonly clinical: Outcome;
  /** The certificate in the reviewer's queue. */
  readonly queue: Outcome;
  /** The certificate file (refused without the certificate capability's Host Permission). */
  readonly file: Outcome;
  /** The certificate on the person's own page. */
  readonly ownCertificate: Outcome;
  /** Linking the spell to an earlier one (a clinical write). */
  readonly link: Outcome;
}

const CASES: Readonly<Record<Viewer, Expected>> = {
  hr: { cases: 'shown', benefitCase: 'shown', clinical: 'hidden', queue: 'refused', file: 'hidden', ownCertificate: 'hidden', link: 'refused' },
  hr_time_only: { cases: 'hidden', benefitCase: 'hidden', clinical: 'hidden', queue: 'refused', file: 'hidden', ownCertificate: 'hidden', link: 'refused' },
  manager: { cases: 'hidden', benefitCase: 'hidden', clinical: 'hidden', queue: 'refused', file: 'hidden', ownCertificate: 'hidden', link: 'refused' },
  reviewer: { cases: 'shown', benefitCase: 'shown', clinical: 'shown', queue: 'shown', file: 'shown', ownCertificate: 'hidden', link: 'shown' },
  self: { cases: 'refused', benefitCase: 'shown', clinical: 'hidden', queue: 'refused', file: 'refused', ownCertificate: 'shown', link: 'refused' },
  self_plain: { cases: 'refused', benefitCase: 'hidden', clinical: 'hidden', queue: 'refused', file: 'refused', ownCertificate: 'shown', link: 'refused' },
  colleague: { cases: 'refused', benefitCase: 'hidden', clinical: 'hidden', queue: 'refused', file: 'refused', ownCertificate: 'hidden', link: 'refused' },
};

let w: LeavesWorld;
let sicknessId: Id;
let earlierId: Id;
let certificateId: Id;
const viewers = new Map<Viewer, TestContext>();

beforeAll(async () => {
  w = await leavesWorld();
  earlierId = (await recordAbsence(w.t.ctx, { relationshipId: w.worker.relationshipId, typeCode: 'br.sickness', startsOn: day('2026-11-15'), endsOn: day('2026-11-18') })).id;
  sicknessId = (await recordAbsence(w.t.ctx, { relationshipId: w.worker.relationshipId, typeCode: 'br.sickness', startsOn: day('2026-12-01'), endsOn: day('2026-12-31') })).id;
  const plain = await sessionOf(w, w.worker, 'cleide-plain');
  certificateId = (await submitMyCertificate(plain.ctx, { absenceId: sicknessId, file: PHOTO })).id;
  expect(await drainOutbox(w.t.ctx)).toMatchObject({ gaveUp: 0 });

  viewers.set('hr', w.t);
  const timeOnly = await w.t.asUser({ id: 'hr-time-only' }, { permissions: [VIEW, MANAGE, CERTIFICATES] });
  await grantFor(w.t, timeOnly, { capabilities: [VIEW, MANAGE], dataClasses: ['directory', 'employment', 'time'] });
  viewers.set('hr_time_only', timeOnly);
  // The manager holds the Host Permissions of HR; the access rules decide.
  const manager = await w.t.asUser({ id: 'marta' }, { permissions: [VIEW, MANAGE, CERTIFICATES, REQUEST, 'huvela.self.use', 'huvela.health_occupational.read', 'huvela.health_clinical.read'] });
  await linkFor(w.t, manager, w.manager.personId);
  viewers.set('manager', manager);
  viewers.set('reviewer', (await designatedReviewer(w)).user);
  // The same person, signed in with the class Permissions an editor's Role carries.
  viewers.set('self', await w.t.asUser({ id: 'cleide-plain', name: 'cleide-plain' }, { permissions: ['huvela.self.use', REQUEST, 'huvela.health_occupational.read', 'huvela.health_clinical.read'] }));
  viewers.set('self_plain', plain);
  viewers.set('colleague', await sessionOf(w, w.colleague, 'caio', ['huvela.health_occupational.read']));
});

const viewer = (key: Viewer) => viewers.get(key)!;

async function outcome<T>(act: Promise<T>, shown: (value: T) => boolean): Promise<Outcome> {
  const result = await act.then(value => ({ value }), (error: unknown) => ({ error }));
  if ('error' in result) {
    if (HuvelaError.is(result.error, 'not_found')) return 'hidden';
    if (HuvelaError.is(result.error, 'no_access') || HuvelaError.is(result.error, 'no_permission')) return 'refused';
    throw result.error;
  }
  return shown(result.value) ? 'shown' : 'hidden';
}

describe.each(Object.entries(CASES) as [Viewer, Expected][])('what %s gets of a sickness', (key, expected) => {
  it('on the leaves page', async () => {
    expect(await outcome(leaveCases(viewer(key).ctx, { filter: 'all' }), view => view.items.some(item => item.absenceId === sicknessId))).toBe(expected.cases);
  });

  it('on the leave panel: the Benefit Case, and the clinical record only for a clinical reader', async () => {
    expect(await outcome(leaveDetail(viewer(key).ctx, { absenceId: sicknessId }), detail => detail.benefitCase !== null)).toBe(expected.benefitCase);
    expect(await outcome(leaveDetail(viewer(key).ctx, { absenceId: sicknessId }), detail => detail.clinical !== null)).toBe(expected.clinical);
  });

  it('of the certificate: the queue, the file, and the person\'s own page', async () => {
    const queued = await outcome(certificateQueue(viewer(key).ctx, {}), queue => queue.items.some(item => item.id === certificateId));
    expect(queued === 'hidden' ? 'refused' : queued).toBe(expected.queue);
    expect(await outcome(openCertificateFile(viewer(key).ctx, { certificateId, reason: 'Conferir o período' }), link => typeof link.url === 'string')).toBe(expected.file);
    expect(await outcome(myLeaves(viewer(key).ctx, {}), mine => mine.certificates.some(item => item.id === certificateId && item.reviewState === 'received'))).toBe(expected.ownCertificate);
  });

  it('when linking the spell to an earlier one', async () => {
    const result = await outcome(linkContinuation(viewer(key).ctx, { absenceId: sicknessId, continuesAbsenceId: earlierId }), () => true);
    expect(result === 'hidden' ? 'refused' : result).toBe(expected.link);
  });
});

/** A sickness on a fresh Legal Entity (the generic pack, which records leaves with no statutory rule). */
async function arrangeSickness(t: TestContext, subject?: { relationshipId: Id; personId: Id }) {
  const relationship = subject ?? await (async () => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    return t.people.addRelationship({ name: 'Pessoa da Matriz', legalEntityId: legalEntityId!, start: day('2024-01-02') });
  })();
  await grantFor(t, t, { capabilities: [VIEW, MANAGE] });
  const recorded = await recordAbsence(t.ctx, { relationshipId: relationship.relationshipId, typeCode: 'generic.sickness', startsOn: day('2026-12-01'), endsOn: day('2026-12-04') });
  return { ...relationship, absenceId: recorded.id };
}

describeAccessCases({
  name: 'GET /api/huvela/ui/time-off/leaves',
  route: leavesRoute,
  arrange: async (t) => {
    await arrangeSickness(t);
    return { query: { filter: 'all' } };
  },
  anotherOrganization: response => expect(response.body).toMatchObject({ items: [] }),
  population: { capability: VIEW, expect: 'absent', arrange: async (t, subject) => ({ request: { query: { filter: 'all' } }, markers: [(await arrangeSickness(t, subject)).absenceId] }) },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/time-off/certificates',
  route: certificatesRoute,
  arrange: async () => ({ query: {} }),
  anotherOrganization: response => expect(response.body).toMatchObject({ items: [] }),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/time-off/formalities',
  route: formalitiesRoute,
  arrange: async () => ({ query: {} }),
  anotherOrganization: response => expect(response.body).toMatchObject({ items: [] }),
});
