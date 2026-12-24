/**
 * The world the tests of `pay`'s recurring elements and employer records share: an Organization
 * whose people port answers like the real one, a Brazilian and a generic Legal Entity with the
 * starter Pay Elements, hires through the `people` entry point, later Movements through the
 * Movement core (as `base.test.ts` does), and users holding a reference profile or linked to a
 * hired Person.
 */
import { vi } from 'vitest';
import { addIdentifier, confirmRelationship, createPerson, draftRelationship, peoplePortAdapter } from '../../../server/areas/people';
import { applyMovement, insertMovement, validateMovement } from '../../../server/areas/people/relationships/core/movements';
import type { MovementType } from '../../../server/areas/people/relationships/core/ports';
import { elementByCode, installStarterElements, savePaySchedule } from '../../../server/areas/pay';
import { defaults as payDefaults } from '../../../server/areas/pay/defaults';
import { defaults as payrollDefaults } from '../../../server/areas/payroll/defaults';
import { cnpjOf, fictionalCnpjRoot, fictionalCpf } from '../../../server/demo/domain/numbers';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { defineCommand, defineQuery } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import type { PeoplePort } from '../../../server/kernel/people-port';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { createLegalEntity } from '../../../server/kernel/structure';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import { type TestContext, accessAdministrator, createTestContext, grantFor, linkFor, testLegalEntities } from '../../support';
import { placementFacts } from '../people/placement';

export const day = (text: string) => LocalDate.parse(text);

let names = 0;
let entities = 0;

/** Registers the reference defaults the tests read (the payroll approver, the analyst's extensions). */
export function registerPayDefaults(): void {
  registerDefaults('access', accessDefaults);
  registerDefaults('payroll', payrollDefaults);
  if (payDefaults) registerDefaults('pay', payDefaults);
}

/** Makes the test context's people port the `people` area's own adapter, reading the real tables. */
export function realPeople(t: TestContext): void {
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
}

export const SPECIALIST = ['huvela.people.view', 'huvela.people.manage', 'huvela.people.export', 'huvela.pay.view', 'huvela.pay.manage'];

export interface World {
  readonly t: TestContext;
  readonly br: Id;
  readonly pt: Id;
}

/** A Brazilian Legal Entity with its monthly schedule and the starter set (the Brazil pack's elements among them). */
export async function brazilian(t: TestContext): Promise<Id> {
  entities += 1;
  const entity = await createLegalEntity(t.ctx, {
    country: 'BR',
    taxId: cnpjOf(fictionalCnpjRoot(`pay-records-test:${entities}`), 1),
    legalName: 'Empresa Teste Registros de Pagamento Ltda.',
    currency: 'BRL',
    timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  await savePaySchedule(t.ctx, { legalEntityId: entity.id, name: 'Folha mensal', frequency: 'monthly', paymentRule: 'day_of_next_month', paymentOffset: 5, cutOffDays: 5, activeFrom: day('2020-01-01') });
  await installStarterElements(t.ctx, { legalEntityId: entity.id, from: day('2024-01-01') });
  return entity.id;
}

/** An Organization with the real people port, a Grant over people and pay with every class, and two Legal Entities. */
export async function world(): Promise<World> {
  const t = await createTestContext({ permissions: 'all' });
  realPeople(t);
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: SPECIALIST });
  const [pt] = await testLegalEntities(t, 1);
  return { t, br: await brazilian(t), pt: pt! };
}

export interface Hired {
  readonly id: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly movementId: Id;
}

/** Drafts and confirms a hire; `facts` replaces groups of `placementFacts` (`base_pay`, `pay.recurring`). */
export async function hire(t: TestContext, input: { legalEntityId: Id; start: string; facts?: Record<string, unknown> }): Promise<Hired> {
  names += 1;
  const civil = { legalName: `Bianca Moreira ${names}`, givenNames: 'Bianca', familyNames: `Moreira ${names}`, birthDate: day('1991-03-04') };
  const person = await createPerson(t.ctx, { civilIdentity: civil });
  await addIdentifier(t.ctx, { personId: person.id, scheme: 'cpf', issuingCountry: 'BR', value: fictionalCpf(`pay-records-test:${names}`) });
  const drafted = await draftRelationship(t.ctx, {
    personId: person.id,
    legalEntityId: input.legalEntityId,
    kind: 'employee',
    start: day(input.start),
    contractTerms: {},
    facts: await placementFacts(t, input.legalEntityId, { base_pay: { amount: '3500.00', payUnit: 'monthly' }, ...input.facts }),
  });
  if (drafted.findings.length > 0) throw new Error(JSON.stringify(drafted.findings));
  const confirmed = await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  return { id: drafted.relationship.id, personId: person.id, legalEntityId: input.legalEntityId, movementId: confirmed.movementId };
}

export interface MoveInput {
  readonly hired: Hired;
  readonly country: string;
  readonly type?: MovementType;
  readonly effectiveDate: string;
  readonly reasonCode?: string | null;
  readonly changes: Record<string, unknown>;
}

const subjectOf = (input: MoveInput) => ({ id: input.hired.id, personId: input.hired.personId, legalEntityId: input.hired.legalEntityId, country: input.country, kind: 'employee' as const });

/** The error findings a Movement would get, writing nothing. */
export const findingsOf = defineQuery('test.payRecordsFindings', async (ctx, input: MoveInput) => {
  const validated = await validateMovement(ctx, { subject: subjectOf(input), type: input.type ?? 'pay_change', effectiveDate: day(input.effectiveDate), proposed: input.changes, reasonCode: input.reasonCode ?? null });
  return validated.findings.filter(finding => finding.severity === 'error').map(finding => ({ group: finding.group, labelKey: finding.labelKey, field: finding.field }));
});

/** A later Movement applied through the Movement core. */
export const move = defineCommand('test.payRecordsMove', async (ctx, input: MoveInput) => {
  const subject = subjectOf(input);
  const type = input.type ?? 'pay_change';
  const validated = await validateMovement(ctx, { subject, type, effectiveDate: day(input.effectiveDate), proposed: input.changes, reasonCode: input.reasonCode ?? null });
  const errors = validated.findings.filter(finding => finding.severity === 'error');
  if (errors.length > 0) throw new Error(JSON.stringify(errors));
  const movement = await insertMovement(ctx, { subject, type, reasonCode: input.reasonCode ?? null, effectiveDate: day(input.effectiveDate), validated });
  return applyMovement(ctx, movement, subject);
});

/** The id of an element of the starter set. */
export async function element(t: TestContext, code: string): Promise<Id> {
  const found = await elementByCode(t.ctx, code);
  if (!found) throw new Error(`No element ${code}`);
  return found.id;
}

/** A user holding a reference profile over a Legal Entity, linked to a Person hired there. */
export async function holder(t: TestContext, input: { id: string; profile: string; legalEntityId: Id; permissions: readonly string[] }): Promise<TestContext & { personId: Id }> {
  const user = await t.asUser({ id: input.id, name: input.id }, { permissions: input.permissions as never });
  const hired = await hire(t, { legalEntityId: input.legalEntityId, start: '2020-01-02' });
  await linkFor(t, user, hired.personId);
  const admin = await accessAdministrator(t);
  const profile = (await listProfiles(admin.ctx, {})).find(item => item.key === input.profile);
  if (!profile) throw new Error(`No reference profile ${input.profile}`);
  await grantAccess(admin.ctx, { userId: user.session.user.id, profileId: profile.id, legalEntityIds: [input.legalEntityId], justification: 'Test', reason: 'Test' });
  return Object.assign(user, { personId: hired.personId });
}

/** A user linked to a hired Person, with the Host Permissions a worker has. */
export async function worker(t: TestContext, hired: Hired, id: string, permissions: readonly string[]): Promise<TestContext> {
  const user = await t.asUser({ id, name: id }, { permissions: permissions as never });
  await linkFor(t, user, hired.personId);
  return user;
}
