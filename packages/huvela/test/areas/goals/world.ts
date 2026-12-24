/**
 * Test arrangements for the `goals` area: one Legal Entity, a unit tree (Grupo → Fábrica →
 * Produção, and Comercial), the people of the plant in the harness's people port, linked users with
 * `huvela.goals.use`, a Goals Steward with a Grant, and two cycles: "2027 H1" in planning (free
 * edits, approval `none`) and "Q4 2026" in execution, past its plan lock. A test that moves time
 * passes its own clock.
 */
import { GOALS_MANAGE, GOALS_USE, saveCycle } from '../../../server/areas/goals';
import { saveUnit } from '../../../server/areas/org';
import { defaults as orgDefaults } from '../../../server/areas/org/defaults';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import type { Id } from '../../../server/kernel/ids';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { type Clock, LocalDate, TimeZone } from '../../../server/kernel/time';
import { type TestContext, createTestContext, grantFor, linkFor, testLegalEntities } from '../../support';

registerDefaults('access', accessDefaults);
registerDefaults('org', orgDefaults);

export const day = (text: string) => LocalDate.parse(text);
const SINCE = day('2024-01-02');

let users = 0;

export interface Person {
  readonly personId: Id;
  readonly relationshipId: Id;
  readonly user: TestContext;
}

export async function world(options: { clock?: Clock } = {}) {
  const t = await createTestContext({ permissions: 'all', ...(options.clock ? { clock: options.clock } : {}) });
  await ensureDefaults(t.ctx);
  const [legalEntityId] = await testLegalEntities(t, 1);
  const group = await saveUnit(t.ctx, { name: 'Grupo', parentId: null, typeCode: 'company', validFrom: day('2020-01-01') });
  const plant = await saveUnit(t.ctx, { name: 'Fábrica', parentId: group.id, typeCode: 'department', validFrom: day('2020-01-01') });
  const production = await saveUnit(t.ctx, { name: 'Produção', parentId: plant.id, typeCode: 'department', validFrom: day('2020-01-01') });
  const commercial = await saveUnit(t.ctx, { name: 'Comercial', parentId: group.id, typeCode: 'department', validFrom: day('2020-01-01') });
  t.people.setUnitParent(plant.id, group.id);
  t.people.setUnitParent(production.id, plant.id);
  t.people.setUnitParent(commercial.id, group.id);

  async function person(name: string, options: { managerId?: Id; unitId?: Id; kind?: 'employee' | 'contractor'; permissions?: readonly string[]; start?: ReturnType<typeof day> } = {}): Promise<Person> {
    const relationship = t.people.addRelationship({
      name,
      legalEntityId: legalEntityId!,
      start: options.start ?? SINCE,
      managerId: options.managerId ?? null,
      unitIds: [options.unitId ?? production.id],
      kind: options.kind ?? 'employee',
    });
    users += 1;
    const user = await t.asUser({ id: `goals-user-${users}`, name }, { permissions: (options.permissions ?? [GOALS_USE]) as never });
    await linkFor(t, user, relationship.personId);
    return { personId: relationship.personId, relationshipId: relationship.relationshipId, user };
  }

  const mara = await person('Mara Gestora');
  t.people.setUnitHead(production.id, mara.relationshipId);
  const ana = await person('Ana Operadora', { managerId: mara.relationshipId });
  const caio = await person('Caio Colega');
  const bia = await person('Bia Vendas', { unitId: commercial.id });
  const kim = await person('Kim Terceiro', { kind: 'contractor' });
  const steward = await person('Sara Steward', { unitId: commercial.id, permissions: [GOALS_USE, GOALS_MANAGE] });
  await grantFor(t, steward.user, { capabilities: [GOALS_USE, GOALS_MANAGE], dataClasses: ['directory', 'employment', 'performance'] });

  const h1 = await saveCycle(t.ctx, {
    code: 'h1-2027',
    name: '2027 H1',
    startsOn: day('2027-01-01'),
    endsOn: day('2027-06-30'),
    scope: { kind: 'organization' },
    timeZone: TimeZone.parse('America/Sao_Paulo'),
    planLockOn: day('2027-01-31'),
    closingOpensOn: day('2027-06-01'),
  });
  const q4 = await saveCycle(t.ctx, {
    code: 'q4-2026',
    name: 'Q4 2026',
    startsOn: day('2026-10-01'),
    endsOn: day('2026-12-31'),
    scope: { kind: 'organization' },
    timeZone: TimeZone.parse('America/Sao_Paulo'),
    planLockOn: day('2026-10-15'),
    closingOpensOn: day('2026-12-15'),
  });
  return { t, legalEntityId: legalEntityId!, units: { group, plant, production, commercial }, mara, ana, caio, bia, kim, steward, h1, q4, person };
}

export type World = Awaited<ReturnType<typeof world>>;

/** A definition with one update-sourced Key Result. */
export const definition = (title: string) => ({
  title,
  description: 'Descrição da meta.',
  keyResults: [{ title: 'Refugo da linha 2', kind: 'percentage' as const, direction: 'decrease' as const, startValue: '8', targetValue: '4' }],
});
