/**
 * Arrangements for the leaves and Formalities of time off: a Brazilian Legal Entity, the harness's
 * people port, HR holding the time-off codes through a Grant, a worker's and a manager's own
 * sessions, the confidentiality Policy Document and a Designated Reviewer granted the reference
 * profile `time-off.medical_certificate_reviewer`, and the outbox drained the way the composition
 * delivers it.
 */
import { expect } from 'vitest';
import { defaults as timeOffDefaults } from '../../../server/areas/time-off/defaults';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { acceptDocument, acceptanceToShow, createPolicy, pendingAcceptances } from '../../../server/kernel/documents';
import { defaults as documentsDefaults } from '../../../server/kernel/documents/defaults';
import type { Id } from '../../../server/kernel/ids';
import { drainOutbox } from '../../../server/kernel/outbox';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { createLegalEntity } from '../../../server/kernel/structure';
import { LocalDate, type ManualClock, TimeZone, manualClock } from '../../../server/kernel/time';
import { TEST_NOW, type TestContext, accessAdministrator, createTestContext, grantFor, linkFor } from '../../support';

export const day = (text: string) => LocalDate.parse(text);

registerDefaults('access', accessDefaults);
registerDefaults('documents', documentsDefaults);
if (timeOffDefaults) registerDefaults('time-off', timeOffDefaults);

export const VIEW = 'huvela.time_off.view';
export const MANAGE = 'huvela.time_off.manage';
export const BACKDATE = 'huvela.time_off.backdate';
export const CERTIFICATES = 'huvela.time_off.certificates_review';
export const REQUEST = 'huvela.time_off.request';

/** A one-pixel PNG, as the screens send a photo of a certificate. */
export const PHOTO = { name: 'atestado.png', content: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' };

export interface Person {
  readonly relationshipId: Id;
  readonly personId: Id;
}

export interface LeavesWorld {
  readonly t: TestContext;
  readonly clock: ManualClock;
  readonly entityId: Id;
  /** The manager, and two of their reports. */
  readonly manager: Person;
  readonly worker: Person;
  readonly colleague: Person;
  /** The Designated Reviewer to be, outside the manager's line. */
  readonly reviewer: Person;
}

let worlds = 0;

/** HR's Organization with a Brazilian Legal Entity and four people. */
export async function leavesWorld(): Promise<LeavesWorld> {
  worlds += 1;
  const clock = manualClock(TEST_NOW);
  const t = await createTestContext({ permissions: 'all', clock });
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: [VIEW, MANAGE, BACKDATE, 'huvela.people.view', 'huvela.documents.view', 'huvela.documents.manage'] });
  const entity = await createLegalEntity(t.ctx, {
    country: 'BR',
    taxId: cnpjOf(fictionalCnpjRoot(`time-off-leaves-test:${worlds}`), 1),
    legalName: `Licenças de Teste ${worlds} Ltda.`,
    currency: 'BRL',
    timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  const start = day('2024-01-02');
  const manager = t.people.addRelationship({ name: 'Marta Gestora', legalEntityId: entity.id, start });
  const worker = t.people.addRelationship({ name: 'Cleide Teste', legalEntityId: entity.id, start, managerId: manager.relationshipId });
  const colleague = t.people.addRelationship({ name: 'Caio Colega', legalEntityId: entity.id, start, managerId: manager.relationshipId });
  const reviewer = t.people.addRelationship({ name: 'Rita Revisora', legalEntityId: entity.id, start });
  return { t, clock, entityId: entity.id, manager, worker, colleague, reviewer };
}

/** Delivers what the commands published (the leaves and Formalities reactions among them). */
export async function settle(w: LeavesWorld): Promise<void> {
  expect(await drainOutbox(w.t.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });
}

/** A person's own session, linked to their Person, with what every Role gives a worker, plus `extra`. */
export async function sessionOf(w: LeavesWorld, person: Person, id: string, extra: readonly string[] = []): Promise<TestContext> {
  const user = await w.t.asUser({ id, name: id }, { permissions: ['huvela.self.use', 'huvela.team.use', REQUEST, ...extra] as never });
  await linkFor(w.t, user, person.personId);
  return user;
}

/**
 * The Designated Reviewer: Rita's session, a Grant of the reference profile over the Legal Entity
 * naming the confidentiality policy, and (unless `accepted: false`) her Acceptance of it.
 */
export async function designatedReviewer(w: LeavesWorld, options: { accepted?: boolean } = {}): Promise<{ user: TestContext; grantId: Id }> {
  const user = await sessionOf(w, w.reviewer, 'rita', [VIEW, CERTIFICATES, 'huvela.health_occupational.read', 'huvela.health_clinical.read']);
  const policy = await createPolicy(w.t.ctx, {
    legalEntityId: w.entityId,
    title: 'Termo de confidencialidade de atestados',
    text: 'Os atestados abertos ficam em sigilo.',
    members: { list: [{ relationshipId: w.reviewer.relationshipId }] },
  });
  const admin = await accessAdministrator(w.t);
  const profile = (await listProfiles(admin.ctx, {})).find(item => item.key === 'time-off.medical_certificate_reviewer');
  if (!profile) throw new Error('the reference profile of the medical certificate reviewer is not seeded');
  const grant = await grantAccess(admin.ctx, {
    userId: 'rita',
    profileId: profile.id,
    kind: 'temporary',
    until: day('2027-06-30'),
    reason: 'Revisão de atestados',
    constraints: { requiresAcceptance: { policy: policy.id } },
  });
  if (options.accepted !== false) {
    const [request] = await pendingAcceptances(user.ctx, {});
    if (!request) throw new Error('nothing to accept');
    const shown = await acceptanceToShow(user.ctx, { requestId: request.id });
    await acceptDocument(user.ctx, { requestId: request.id, contentHash: shown.contentHash, confirmed: true }, { expectedVersion: request.version });
  }
  return { user, grantId: grant.id };
}
