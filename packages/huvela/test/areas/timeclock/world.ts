/**
 * Test arrangements for the `timeclock` area: Brazilian and Portuguese Legal Entities and real
 * hires through the people area, which the harness's fake people port is told about with the same
 * ids (the punch reads relationships from the people area and the employment context from the
 * people port, as the server does).
 */
import { cancelRelationship, confirmRelationship, createPerson, draftRelationship } from '../../../server/areas/people';
import { cnpjOf, fictionalCnpjRoot, fictionalCpf } from '../../../server/demo/domain/numbers';
import type { Id } from '../../../server/kernel/ids';
import { linkPerson } from '../../../server/kernel/access';
import { createLegalEntity, getLegalEntity } from '../../../server/kernel/structure';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import { type TestContext, accessAdministrator, createTestContext, grantFor, seen } from '../../support';
import { placementFacts, testEstablishment } from '../people/placement';

export const day = (text: string) => LocalDate.parse(text);
const ROOT = fictionalCnpjRoot('timeclock-test:alfa');
let names = 0;

export interface Hired {
  readonly personId: Id;
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
  readonly establishmentId: Id;
}

/** A Brazilian Legal Entity (a company in São Paulo). */
export async function brazilianEntity(t: TestContext, order = 1): Promise<Id> {
  const entity = await createLegalEntity(t.ctx, {
    country: 'BR', taxId: cnpjOf(ROOT, order), legalName: `Alfa Ponto ${order} Ltda.`, currency: 'BRL', timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  return entity.id;
}

/** A Portuguese Legal Entity on the `generic` pack. */
export async function portugueseEntity(t: TestContext): Promise<Id> {
  const entity = await createLegalEntity(t.ctx, {
    country: 'PT', taxId: '500000321', legalName: 'Alfa Ponto Europa, Lda.', currency: 'EUR', timeZone: TimeZone.parse('Europe/Lisbon'),
  });
  return entity.id;
}

/**
 * Hires a worker: a confirmed employee starting long before the test clock, unless told otherwise.
 * `managerId` is the manager's relationship, known to the harness's people port only (the access
 * kernel's reporting line reads it there).
 */
export async function hire(t: TestContext, input: {
  legalEntityId: Id;
  start?: string;
  end?: string;
  kind?: 'employee' | 'intern' | 'officer';
  personId?: Id;
  managerId?: Id;
  /** The Units the harness's people port places the worker in (for Grants over Units). */
  unitIds?: readonly Id[];
  confirm?: boolean;
  cancel?: boolean;
}): Promise<Hired> {
  names += 1;
  const brazilian = (await getLegalEntity(t.ctx, { id: input.legalEntityId })).country === 'BR';
  const name = `Marta Prado ${names}`;
  const personId = input.personId ?? (await createPerson(t.ctx, {
    civilIdentity: { legalName: name, givenNames: 'Marta', familyNames: `Prado ${names}`, birthDate: day('1992-03-04') },
    ...(brazilian ? { identifiers: [{ scheme: 'cpf', issuingCountry: 'BR', value: fictionalCpf(`timeclock-test:${names}`) }] } : {}),
  })).id;
  const drafted = await draftRelationship(t.ctx, {
    personId,
    legalEntityId: input.legalEntityId,
    kind: input.kind ?? 'employee',
    start: day(input.start ?? '2024-01-02'),
    contractTerms: { contractType: 'indefinite', weeklyHours: 40 },
    facts: await placementFacts(t, input.legalEntityId),
  });
  if (input.confirm !== false) {
    await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  }
  if (input.cancel === true) {
    await cancelRelationship(t.ctx, { relationshipId: drafted.relationship.id, reason: 'Desistiu antes de começar' }, { expectedVersion: 2 });
  }
  const establishmentId = await testEstablishment(t, input.legalEntityId);
  if (!input.personId) t.people.addPerson({ personId, name });
  t.people.addRelationship({
    relationshipId: drafted.relationship.id,
    personId,
    legalEntityId: input.legalEntityId,
    start: day(input.start ?? '2024-01-02'),
    end: input.end ? day(input.end) : null,
    establishmentId,
    ...(input.managerId ? { managerId: input.managerId } : {}),
    ...(input.unitIds ? { unitIds: input.unitIds } : {}),
    ...(input.kind ? { kind: input.kind } : {}),
  });
  return { personId, relationshipId: drafted.relationship.id, legalEntityId: input.legalEntityId, establishmentId };
}

/** A Host User linked to a Person who may punch: the worker at their own session. */
export async function worker(t: TestContext, hired: Pick<Hired, 'personId'>, id = `worker-${hired.personId}`): Promise<TestContext> {
  const user = await t.asUser({ id, name: id }, { permissions: ['huvela.self.use', 'huvela.timeclock.punch'] });
  await seen(user);
  await linkPerson((await accessAdministrator(t)).ctx, { userId: user.session.user.id, personId: hired.personId, reason: 'Test link' });
  return user;
}

/** The test user as an administrator: every Host Permission and a Grant over everyone for people and time. */
export async function administrator(options: Parameters<typeof createTestContext>[0] = {}): Promise<TestContext> {
  const t = await createTestContext({ permissions: 'all', ...options });
  await grantFor(t, t, { capabilities: ['huvela.people.view', 'huvela.people.manage', 'huvela.movements.manage', 'huvela.timeclock.manage', 'huvela.protected.read'] });
  return t;
}

export { LocalDate };

/** Links the test user's own session to a Person, so that the session punches as them. */
export async function linkSession(t: TestContext, personId: Id): Promise<void> {
  await seen(t);
  await linkPerson((await accessAdministrator(t)).ctx, { userId: t.session.user.id, personId, reason: 'Test link' });
}
