/**
 * The climate tests' shared world on the fake people port: one Legal Entity whose root unit holds
 * a plant (Production, Maintenance, Quality and people assigned to the plant itself) and a Sales
 * unit; colleagues with Host Users and three plant operators without one. A published
 * general climate survey and pulse survey from the shipped templates.
 */
import type { PermissionCode } from '@imans/app-kit';
import { publishSurvey, saveSurveyDraft } from '../../../server/areas/climate';
import { defaults as climateDefaults } from '../../../server/areas/climate/defaults';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { type Id, newId } from '../../../server/kernel/ids';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { Duration } from '../../../server/kernel/quantities';
import { Instant, LocalDate, TimeZone, manualClock } from '../../../server/kernel/time';
import { TEST_NOW, type TestContext, createTestContext, linkFor, testLegalEntities } from '../../support';

registerDefaults('access', accessDefaults);
if (climateDefaults) registerDefaults('climate', climateDefaults);

export const day = (text: string) => LocalDate.parse(text);
export const days = (n: number) => Duration.hours(24 * n);

export const ROOT = newId();
export const PLANT = newId();
export const PRODUCTION = newId();
export const MAINTENANCE = newId();
export const QUALITY = newId();
export const SALES = newId();

export const MANAGE: PermissionCode = 'huvela.climate.manage';
export const VIEW: PermissionCode = 'huvela.climate.view';

export interface Member {
  readonly personId: Id;
  readonly relationshipId: Id;
  /** `null` for someone without a Host User. */
  readonly user: TestContext | null;
}

let users = 0;

export async function world() {
  const clock = manualClock(TEST_NOW);
  const t = await createTestContext({ clock, permissions: 'all' });
  await ensureDefaults(t.ctx);
  const [entity] = await testLegalEntities(t, 1);
  t.people.setUnitParent(ROOT, null);
  t.people.setUnitParent(SALES, ROOT);
  t.people.setUnitParent(PLANT, ROOT);
  for (const unit of [PRODUCTION, MAINTENANCE, QUALITY]) t.people.setUnitParent(unit, PLANT);

  const add = async (name: string, unit: Id, options: { user?: boolean; start?: LocalDate; kind?: 'employee' | 'contractor' | 'intern' } = {}): Promise<Member> => {
    const relationship = t.people.addRelationship({
      name,
      legalEntityId: entity!,
      start: options.start ?? day('2021-03-01'),
      unitIds: [unit],
      establishmentId: newId(),
      ...(options.kind ? { kind: options.kind } : {}),
    });
    if (options.user === false) return { personId: relationship.personId, relationshipId: relationship.relationshipId, user: null };
    users += 1;
    const user = await t.asUser({ id: `climate-person-${users}`, name }, { permissions: ['huvela.self.use'] });
    await linkFor(t, user, relationship.personId);
    return { personId: relationship.personId, relationshipId: relationship.relationshipId, user };
  };
  const many = async (prefix: string, unit: Id, count: number, options: { user?: boolean } = {}) => {
    const list: Member[] = [];
    for (let n = 0; n < count; n += 1) list.push(await add(`${prefix} ${n + 1}`, unit, options));
    return list;
  };

  const production = await many('Operador', PRODUCTION, 10);
  const withoutUser = await many('Operador sem acesso', PRODUCTION, 3, { user: false });
  const maintenance = await many('Técnico', MAINTENANCE, 4);
  const quality = await many('Analista', QUALITY, 2);
  const plant = await many('Assistente', PLANT, 2);
  const sales = await many('Vendedor', SALES, 9);
  const contractor = await add('Prestador', SALES, { kind: 'contractor' });

  const climate = await saveSurveyDraft(t.ctx, { template: 'general_climate' });
  const annual = await publishSurvey(t.ctx, { surveyId: climate.id });
  const pulseDraft = await saveSurveyDraft(t.ctx, { template: 'pulse' });
  const pulse = await publishSurvey(t.ctx, { surveyId: pulseDraft.id });

  return { t, clock, entity: entity!, production, withoutUser, maintenance, quality, plant, sales, contractor, annual, pulse };
}

export type World = Awaited<ReturnType<typeof world>>;

/** Every employee of the Organization. */
export const EVERYONE = { groups: [[{ kind: 'relationship_kind', values: ['employee'] }]], persons: [], exclusions: { groups: [], persons: [] } };

/** A Round's instants: opening now, closing in two weeks, results shared a week later. */
export function window(w: World) {
  const now = w.clock.now();
  const closesAt = Instant.plus(now, days(14));
  return { opensAt: now, closesAt, shareOn: LocalDate.addDays(Instant.inZone(closesAt, TimeZone.utc).date, 7) };
}
