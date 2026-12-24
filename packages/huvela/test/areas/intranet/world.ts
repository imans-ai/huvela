/**
 * The intranet tests' shared world on the fake people port: two Legal Entities (`first`, a plant
 * at Manaus and an office at São Paulo; `second`), readers of each kind, a communicator whose
 * Grant covers the first entity, a reviewer holding the communicator profile there, and the
 * reference defaults the area relies on (categories, the communicator profile).
 */
import type { PermissionCode } from '@imans/app-kit';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { defaults as intranetDefaults } from '../../../server/areas/intranet/defaults';
import { type Id, newId } from '../../../server/kernel/ids';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import { type TestContext, type TestContextOptions, accessAdministrator, createTestContext, grantFor, linkFor, seen, testLegalEntities } from '../../support';

registerDefaults('access', accessDefaults);
registerDefaults('intranet', intranetDefaults);

export const day = (text: string) => LocalDate.parse(text);
export const MANAUS = newId();
export const SAO_PAULO = newId();

export const VIEW: PermissionCode = 'huvela.intranet.view';
export const POST: PermissionCode = 'huvela.intranet.post';
export const ANNOUNCE: PermissionCode = 'huvela.intranet.announce';
export const SPACES_MANAGE: PermissionCode = 'huvela.intranet.spaces_manage';
const READER: PermissionCode[] = [VIEW, POST];
const COMMUNICATOR: PermissionCode[] = [VIEW, POST, ANNOUNCE, SPACES_MANAGE, 'huvela.audiences.use'];

/** Gives `user` a Grant of a reference profile, by key. */
export async function grantProfile(t: TestContext, user: TestContext, key: string, legalEntityIds: readonly Id[] | null): Promise<void> {
  const admin = await accessAdministrator(t);
  await seen(user);
  const profile = (await listProfiles(admin.ctx, {})).find(item => item.key === key);
  if (!profile) throw new Error(`No reference profile ${key}`);
  await grantAccess(admin.ctx, {
    userId: user.session.user.id,
    profileId: profile.id,
    kind: 'standard',
    legalEntityIds,
    unitIds: null,
    justification: 'Test Grant',
    from: null,
    until: null,
    reason: 'Test Grant',
  });
}

export async function world(options: { readonly clock?: TestContextOptions['clock'] } = {}) {
  const t = await createTestContext(options.clock ? { clock: options.clock } : {});
  await ensureDefaults(t.ctx);
  const [first, second] = await testLegalEntities(t, 2);
  const add = (name: string, input: Partial<Parameters<TestContext['people']['addRelationship']>[0]> = {}) =>
    t.people.addRelationship({ name, legalEntityId: first!, start: day('2022-03-01'), establishmentId: MANAUS, ...input });
  const people = {
    comms: add('Clara Comunicação', { establishmentId: SAO_PAULO }),
    reviewer: add('Rui Revisor', { establishmentId: SAO_PAULO }),
    ana: add('Ana Prado'),
    bia: add('Bia Torres', { establishmentId: SAO_PAULO }),
    caio: add('Caio Lins', { legalEntityId: second!, establishmentId: null }),
    agency: add('Edu Agência', { kind: 'external_worker' }),
    leaver: add('Lia Saída', { end: day('2026-06-30') }),
    starter: add('Teo Novo', { start: day('2026-12-01') }),
  };
  const user = async (key: keyof typeof people, permissions: PermissionCode[] = READER) => {
    const context = await t.asUser({ id: `user-${key}`, name: key }, { permissions });
    await linkFor(t, context, people[key].personId);
    return context;
  };
  const comms = await user('comms', COMMUNICATOR);
  await grantFor(t, comms, { capabilities: [ANNOUNCE, SPACES_MANAGE, 'huvela.audiences.use'], legalEntityIds: [first!] });
  const reviewer = await user('reviewer', COMMUNICATOR);
  await grantProfile(t, reviewer, 'intranet.communicator', [first!]);
  return { t, first: first!, second: second!, people, user, comms, reviewer };
}

export type World = Awaited<ReturnType<typeof world>>;

/** A plain announcement's fields. */
export function announcement(input: { readonly title?: string; readonly priority?: 'normal' | 'important'; readonly category?: string } = {}) {
  return {
    category: input.category ?? 'general',
    priority: input.priority ?? 'normal',
    authoritativeLocale: 'pt-br',
    variants: [{ locale: 'pt-br', title: input.title ?? 'Recesso de fim de ano', bodyHtml: '<p>A empresa fecha entre o Natal e o Ano-Novo.</p>' }],
  };
}
