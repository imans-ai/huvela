/**
 * Test arrangements for the `worktime` area: Brazilian and Portuguese Legal Entities, real hires
 * through the people area (with the Working-time Arrangement in their facts), which the harness's
 * fake people port is told about with the same ids, and Movements applied the way the people
 * engine applies an approved one.
 */
import { confirmRelationship, createPerson, draftRelationship } from '../../../server/areas/people';
import { applyMovement, insertMovement, validateMovement } from '../../../server/areas/people/relationships/core/movements';
import { subjectOf } from '../../../server/areas/people/movements/engine/rows';
import { cnpjOf, fictionalCnpjRoot, fictionalCpf } from '../../../server/demo/domain/numbers';
import { type CommandContext, defineCommand } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { createLegalEntity, getLegalEntity } from '../../../server/kernel/structure';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import { type TestContext, createTestContext, grantFor } from '../../support';
import { placementFacts, testEstablishment } from '../people/placement';

export const day = (text: string) => LocalDate.parse(text);
const ROOT = fictionalCnpjRoot('worktime-test:alfa');
let names = 0;
let entities = 0;

export interface Hired {
  readonly personId: Id;
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
  readonly establishmentId: Id;
}

/** A Brazilian Legal Entity (a company in São Paulo). */
export async function brazilianEntity(t: TestContext): Promise<Id> {
  entities += 1;
  const entity = await createLegalEntity(t.ctx, {
    country: 'BR', taxId: cnpjOf(ROOT, entities), legalName: `Alfa Jornada ${entities} Ltda.`, currency: 'BRL', timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  return entity.id;
}

/** A Portuguese Legal Entity on the `generic` pack. */
export async function portugueseEntity(t: TestContext): Promise<Id> {
  const entity = await createLegalEntity(t.ctx, {
    country: 'PT', taxId: '500000445', legalName: 'Alfa Jornada Europa, Lda.', currency: 'EUR', timeZone: TimeZone.parse('Europe/Lisbon'),
  });
  return entity.id;
}

/** An administrator: every Host Permission and a Grant over everyone for people and time. */
export async function administrator(): Promise<TestContext> {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: ['huvela.people.view', 'huvela.people.manage', 'huvela.movements.manage', 'huvela.time.view', 'huvela.time.configure'] });
  return t;
}

/**
 * Hires a confirmed employee starting long before the test clock. `arrangement` is the value of the
 * `worktime.arrangement` group the hire carries (default `{}`, the standard schedule); `null` leaves
 * the group out.
 */
export async function hire(t: TestContext, input: {
  legalEntityId: Id;
  start?: string;
  kind?: 'employee' | 'intern';
  weeklyHours?: number;
  arrangement?: Record<string, unknown> | null;
}): Promise<Hired> {
  names += 1;
  const brazilian = (await getLegalEntity(t.ctx, { id: input.legalEntityId })).country === 'BR';
  const name = `Joana Prates ${names}`;
  const personId = (await createPerson(t.ctx, {
    civilIdentity: { legalName: name, givenNames: 'Joana', familyNames: `Prates ${names}`, birthDate: day('1990-05-06') },
    ...(brazilian ? { identifiers: [{ scheme: 'cpf', issuingCountry: 'BR', value: fictionalCpf(`worktime-test:${names}`) }] } : {}),
  })).id;
  const facts = await placementFacts(t, input.legalEntityId);
  if (input.arrangement === null) delete facts['worktime.arrangement'];
  else if (input.arrangement) facts['worktime.arrangement'] = input.arrangement;
  const start = day(input.start ?? '2024-01-02');
  const drafted = await draftRelationship(t.ctx, {
    personId,
    legalEntityId: input.legalEntityId,
    kind: input.kind ?? 'employee',
    start,
    contractTerms: { contractType: input.kind === 'intern' ? 'fixed_term' : 'indefinite', weeklyHours: input.weeklyHours ?? 40, ...(input.kind === 'intern' ? { plannedEnd: day('2027-01-01') } : {}) },
    facts,
  });
  const failed = drafted.findings.filter(finding => finding.severity === 'error');
  if (failed.length > 0) throw new Error(`The hire has findings: ${JSON.stringify(failed)}`);
  await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  const establishmentId = await testEstablishment(t, input.legalEntityId);
  t.people.addPerson({ personId, name });
  t.people.addRelationship({ relationshipId: drafted.relationship.id, personId, legalEntityId: input.legalEntityId, start, establishmentId, ...(input.kind ? { kind: input.kind } : {}) });
  return { personId, relationshipId: drafted.relationship.id, legalEntityId: input.legalEntityId, establishmentId };
}

const movementCommand = defineCommand('worktime-test.applyMovement', async (ctx: CommandContext, input: { relationshipId: Id; type: 'contract_change' | 'transfer'; effectiveDate: LocalDate; changes: Record<string, unknown> }) => {
  const { subject } = await subjectOf(ctx, input.relationshipId, { lock: true });
  const validated = await validateMovement(ctx, { subject, type: input.type, effectiveDate: input.effectiveDate, proposed: input.changes });
  const errors = validated.findings.filter(finding => finding.severity === 'error');
  const movement = await insertMovement(ctx, { subject, type: input.type, reasonCode: null, effectiveDate: input.effectiveDate, validated });
  if (errors.length > 0) return { applied: false, movementId: movement.id, errors };
  await applyMovement(ctx, movement, subject);
  return { applied: true, movementId: movement.id, errors };
});

/** Validates and, when it has no error, applies a Movement, as the engine does once one is approved. */
export function applyChange(t: TestContext, input: { relationshipId: Id; type: 'contract_change' | 'transfer'; effectiveDate: string; changes: Record<string, unknown> }) {
  return movementCommand(t.ctx, { ...input, effectiveDate: day(input.effectiveDate) });
}
