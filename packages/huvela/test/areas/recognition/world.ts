/**
 * The recognition tests' shared world on the fake people port: one Legal Entity with a plant at
 * Manaus (Production and Maintenance) and an office at São Paulo, colleagues with Host Users, one
 * plant operator without one, the Organization's Company Values, a fake Celebration directory and
 * a fake name veil standing for the people area's Directory and Visibility Restriction.
 */
import type { PermissionCode } from '@imans/app-kit';
import { registerNameVeil } from '../../../server/areas/people/ports';
import { type ListedColleague, registerCelebrationDirectory } from '../../../server/areas/recognition/ports';
import { addCatalogItem } from '../../../server/kernel/catalog';
import { type Id, newId } from '../../../server/kernel/ids';
import { Instant, LocalDate, manualClock } from '../../../server/kernel/time';
import { type TestContext, createTestContext, linkFor, testLegalEntities } from '../../support';

export const day = (text: string) => LocalDate.parse(text);
export const MANAUS = newId();
export const SAO_PAULO = newId();
export const PRODUCTION = newId();
export const MAINTENANCE = newId();

export const USE: PermissionCode = 'huvela.recognition.use';
export const MODERATE: PermissionCode = 'huvela.recognition.moderate';
export const CONFIGURE: PermissionCode = 'huvela.recognition.configure';

/** Monday 16 November 2026, 13:00 UTC. */
export const MONDAY = Instant.parse('2026-11-16T13:00:00Z');

/** Persons the fake veil hides, as a Visibility Restriction would; tests add and clear them. */
export const restricted = new Set<Id>();
/** What the fake Directory answers: who is not listed, and the birthdays published. */
export const directory = { unlisted: new Set<Id>(), birthdays: new Map<Id, { month: number; day: number }>() };

registerNameVeil({ id: 'test.recognition_restriction', veiled: async (_ctx, personIds) => new Set(personIds.filter(id => restricted.has(id))) });
const fakeDirectory = {
  listed: async (_ctx: unknown, input: { readonly personIds: readonly Id[] }) => new Map<Id, ListedColleague>(input.personIds
    .filter(id => !directory.unlisted.has(id) && !restricted.has(id))
    .map(id => [id, { birthday: directory.birthdays.get(id) ?? null }])),
};

export const VALUES = ['together', 'safety'] as const;

export async function world(options: { readonly values?: boolean } = {}) {
  restricted.clear();
  directory.unlisted.clear();
  directory.birthdays.clear();
  const clock = manualClock(MONDAY);
  const t = await createTestContext({ clock });
  // After the composition root registered the people area's Directory.
  registerCelebrationDirectory(fakeDirectory);
  const [entity] = await testLegalEntities(t, 1);
  const add = (name: string, input: Partial<Parameters<TestContext['people']['addRelationship']>[0]> = {}) =>
    t.people.addRelationship({ name, legalEntityId: entity!, start: day('2021-11-18'), establishmentId: MANAUS, unitIds: [PRODUCTION], ...input });
  const people = {
    ana: add('Ana Prado'),
    bia: add('Bia Torres', { start: day('2019-03-04') }),
    caio: add('Caio Lins', { establishmentId: SAO_PAULO, unitIds: [MAINTENANCE] }),
    davi: add('Davi Rocha', { unitIds: [MAINTENANCE] }),
    edu: add('Edu Matos'),
    /** A plant operator with no Host User. */
    gil: add('Gil Souza'),
    leaver: add('Lia Saída', { end: day('2026-06-30') }),
    starter: add('Teo Novo', { start: day('2026-12-01') }),
  };
  const users = new Map<string, TestContext>();
  const user = async (key: Exclude<keyof typeof people, 'gil'>, permissions: PermissionCode[] = [USE]) => {
    const cached = users.get(`${key}:${permissions.join()}`);
    if (cached) return cached;
    const context = await t.asUser({ id: `user-${key}`, name: key }, { permissions });
    await linkFor(t, context, people[key].personId);
    users.set(`${key}:${permissions.join()}`, context);
    return context;
  };
  if (options.values !== false) {
    const admin = await t.asUser({ id: 'catalog-admin', name: 'Catálogo' }, { permissions: 'all' });
    await addCatalogItem(admin.ctx, { kind: 'org.company_value', code: 'together', labels: { 'pt-br': 'Fazer juntos', 'en': 'Do it together' } });
    await addCatalogItem(admin.ctx, { kind: 'org.company_value', code: 'safety', labels: { 'pt-br': 'Segurança em primeiro lugar' } });
  }
  const text = (n = 1) => `Obrigada pela ajuda na parada da linha ${n}, fez toda a diferença para a equipe.`;
  return { t, clock, entity: entity!, people, user, text };
}

export type World = Awaited<ReturnType<typeof world>>;
