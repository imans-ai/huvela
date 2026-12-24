/**
 * Test arrangements for the balances and requests of time off: a Lisbon Legal Entity (the
 * `generic` pack, its starter annual-leave type and a company policy) and a Brazilian one, real
 * hires through the people area (the policy assignment reads the relationship's traits), the
 * harness's people port answering with the people area's own adapter, the HR user with a Grant of
 * the time-off codes, and the worker's and the manager's own sessions.
 */
import { expect, vi } from 'vitest';
import { and, eq, isNotNull } from 'drizzle-orm';
import { confirmRelationship, createPerson, draftRelationship, peoplePortAdapter } from '../../../server/areas/people';
import { defaults as peopleDefaults } from '../../../server/areas/people/defaults';
import { savePolicy } from '../../../server/areas/time-off';
import { defaults as timeOffDefaults } from '../../../server/areas/time-off/defaults';
import { Quantity } from '../../../server/areas/time-off/entitlements/domain/quantity';
import type { LeavePolicyRules } from '../../../server/areas/time-off';
import { cnpjOf, fictionalCnpjRoot, fictionalCpf } from '../../../server/demo/domain/numbers';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import type { Id } from '../../../server/kernel/ids';
import { drainOutbox } from '../../../server/kernel/outbox';
import { outboxDelivery } from '../../../server/kernel/outbox/schema';
import type { PeoplePort } from '../../../server/kernel/people-port';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { createLegalEntity } from '../../../server/kernel/structure';
import { LocalDate, type ManualClock, TimeZone, manualClock } from '../../../server/kernel/time';
import { TEST_NOW, type TestContext, createTestContext, grantFor, linkFor } from '../../support';
import { placementFacts, placementStructure } from '../people/placement';

export const day = (text: string) => LocalDate.parse(text);

registerDefaults('access', accessDefaults);
if (peopleDefaults) registerDefaults('people', peopleDefaults);
if (timeOffDefaults) registerDefaults('time-off', timeOffDefaults);

export const VIEW = 'huvela.time_off.view';
export const MANAGE = 'huvela.time_off.manage';
export const REQUEST = 'huvela.time_off.request';
export const ANNUAL_LEAVE = 'generic.annual_leave';

/** What HR holds: the time-off codes and enough of people to hire. */
const HR = [VIEW, MANAGE, 'huvela.people.view', 'huvela.people.manage', 'huvela.movements.manage', 'huvela.import.prepare', 'huvela.import.commit'];

/** The harness's people port answers with the people area's adapter, so the fake and the tables agree. */
export function realPeople(t: TestContext): void {
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
}

export interface Hired {
  readonly id: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
}

export interface World {
  readonly t: TestContext;
  readonly clock: ManualClock;
  readonly lisbon: Id;
  readonly brazil: Id;
}

let names = 0;
let worlds = 0;

/** HR's Organization: a Lisbon and a Brazilian Legal Entity, the test structure and the defaults. */
export async function world(): Promise<World> {
  worlds += 1;
  const clock = manualClock(TEST_NOW);
  const t = await createTestContext({ permissions: 'all', clock });
  realPeople(t);
  await grantFor(t, t, { capabilities: HR });
  const lisbon = await createLegalEntity(t.ctx, {
    country: 'PT', taxId: String(510000000 + worlds), legalName: `Lusitânia Teste ${worlds}, Lda.`, currency: 'EUR', timeZone: TimeZone.parse('Europe/Lisbon'),
  });
  const brazil = await createLegalEntity(t.ctx, {
    country: 'BR', taxId: cnpjOf(fictionalCnpjRoot(`time-off-requests-test:${worlds}`), 1), legalName: `Alfa Férias ${worlds} Ltda.`, currency: 'BRL', timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  await placementStructure(t);
  await ensureDefaults(t.ctx);
  return { t, clock, lisbon: lisbon.id, brazil: brazil.id };
}

/** Drafts and confirms an employee placed in the test structure, under `managerId` when given. */
export async function hire(w: World, input: { legalEntityId?: Id; start?: string; managerId?: Id; kind?: 'employee' | 'intern' | 'officer' } = {}): Promise<Hired> {
  names += 1;
  const legalEntityId = input.legalEntityId ?? w.lisbon;
  const brazilian = legalEntityId === w.brazil;
  const personId = (await createPerson(w.t.ctx, {
    civilIdentity: { legalName: `Rita Valente ${names}`, givenNames: 'Rita', familyNames: `Valente ${names}`, birthDate: day('1991-05-14'), nationalities: [brazilian ? 'BR' : 'PT'] },
    ...(brazilian ? { identifiers: [{ scheme: 'cpf', issuingCountry: 'BR', value: fictionalCpf(`time-off-requests-test:${names}`) }] } : {}),
  })).id;
  const facts = await placementFacts(w.t, legalEntityId, input.managerId ? { reporting_line: { mode: 'explicit', managerRelationshipId: input.managerId } } : {});
  const contractTerms = brazilian ? { contractType: 'indefinite', weeklyHours: 44 } : {};
  const drafted = await draftRelationship(w.t.ctx, { personId, legalEntityId, kind: input.kind ?? 'employee', start: day(input.start ?? '2024-01-02'), contractTerms, facts });
  if (drafted.findings.length > 0) throw new TypeError(`The test hire has findings: ${JSON.stringify(drafted.findings)}`);
  await confirmRelationship(w.t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  return { id: drafted.relationship.id, personId, legalEntityId };
}

/** Delivers what the commands published: the reporting lines' projection and the reconciliations they trigger. */
export async function settle(w: World): Promise<void> {
  const report = await drainOutbox(w.t.ctx);
  const failures = report.willRetry || report.gaveUp
    ? await w.t.db.select({ subscriber: outboxDelivery.subscriber, error: outboxDelivery.lastError })
        .from(outboxDelivery).where(and(eq(outboxDelivery.organizationId, w.t.organization.id), isNotNull(outboxDelivery.lastError)))
    : [];
  expect(report, JSON.stringify(failures)).toMatchObject({ willRetry: 0, gaveUp: 0 });
}

/** A person's own session, linked to their Person, with the Permissions every Role gives a worker. */
export async function self(w: World, hired: Pick<Hired, 'personId'>, id: string, extra: readonly string[] = []): Promise<TestContext> {
  const user = await w.t.asUser({ id, name: id }, { permissions: ['huvela.self.use', 'huvela.team.use', REQUEST, 'huvela.approvals.decide', ...extra] as never });
  await linkFor(w.t, user, hired.personId);
  realPeople(user);
  return user;
}

/** 22 working days a calendar year, granted on the first day and prorated; leftovers carried for three months. */
export const COMPANY_RULES: LeavePolicyRules = {
  method: 'front_loaded',
  unit: 'working_days',
  quantity: Quantity.of(22),
  ratePerHour: null,
  frequency: null,
  rounding: { step: Quantity.half, mode: 'nearest' },
  cycle: { anchor: 'calendar_date', month: 1, day: 1 },
  prorate: true,
  seniorityTiers: [],
  carryOver: { cap: null, expiresAfterMonths: 3 },
  negativeLimit: Quantity.zero,
  waitingDays: 0,
  pausingCategories: [],
};

/** The Lisbon company policy for annual leave, from the start of the year. */
export async function companyPolicy(w: World, rules: Partial<LeavePolicyRules> = {}): Promise<{ id: Id; version: number }> {
  return savePolicy(w.t.ctx, {
    name: 'Férias anuais',
    absenceTypeCode: ANNUAL_LEAVE,
    rules: { ...COMPANY_RULES, ...rules },
    audience: { legalEntityIds: [w.lisbon], establishmentIds: [], relationshipKinds: ['employee'], workerCategories: [], unitIds: [] },
    validFrom: day('2026-01-01'),
    state: 'active',
  });
}
