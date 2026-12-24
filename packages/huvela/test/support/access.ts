/**
 * Access in tests: give a test user a Grant or a link through the access module's own audited
 * commands, made by a separate access administrator (nobody can grant or link themself), and make
 * the Legal Entities a Grant's population names.
 *
 * ```ts
 * const viewer = await t.asUser({ id: 'viewer' }, { permissions: 'all' });
 * const [paulista] = await testLegalEntities(t, 1);
 * await grantFor(t, viewer, { capabilities: ['huvela.people.view'], dataClasses: ['directory'], legalEntityIds: [paulista] });
 * await linkFor(t, viewer, personId);
 * ```
 */
import { DATA_CLASSES, type DataClass } from '../../server/db/schema/columns';
import {
  type GrantView, type LinkView, createProfile, grantAccess, linkPerson, myAccess,
} from '../../server/kernel/access';
import type { Id } from '../../server/kernel/ids';
import { createLegalEntity } from '../../server/kernel/structure';
import type { LocalDate } from '../../server/kernel/time';
import { TimeZone } from '../../server/kernel/time';
import type { TestContext } from './context';

export interface TestGrant {
  readonly capabilities: readonly string[];
  /** Default: every Data Class. */
  readonly dataClasses?: readonly DataClass[];
  /** null or absent: every Legal Entity. */
  readonly legalEntityIds?: readonly Id[] | null;
  readonly unitIds?: readonly Id[] | null;
  readonly kind?: 'standard' | 'temporary';
  readonly from?: LocalDate;
  readonly until?: LocalDate;
}

let profiles = 0;
let entities = 0;

/** The access administrator of an Organization: a separate user holding the access Permissions. */
export async function accessAdministrator(t: TestContext): Promise<TestContext> {
  return t.asUser({ id: 'access-administrator', name: 'Access Administrator' }, { permissions: ['huvela.access.manage', 'huvela.access.view'] });
}

/** Records a user as seen, the way their first request does. */
export async function seen(user: TestContext): Promise<void> {
  await myAccess(user.ctx, {});
}

/** Gives `user` a Grant of a profile made for it, from the Organization's access administrator. */
export async function grantFor(t: TestContext, user: TestContext, grant: TestGrant): Promise<GrantView> {
  const admin = await accessAdministrator(t);
  await seen(user);
  profiles += 1;
  const profile = await createProfile(admin.ctx, {
    name: `Test profile ${profiles}`,
    capabilities: grant.capabilities,
    dataClasses: grant.dataClasses ?? DATA_CLASSES,
  });
  return grantAccess(admin.ctx, {
    userId: user.session.user.id,
    profileId: profile.id,
    kind: grant.kind ?? (grant.until ? 'temporary' : 'standard'),
    legalEntityIds: grant.legalEntityIds ?? null,
    unitIds: grant.unitIds ?? null,
    justification: 'Test Grant across Legal Entities',
    from: grant.from ?? null,
    until: grant.until ?? null,
    reason: 'Test Grant',
  });
}

/** Links `user` to a Person, from the Organization's access administrator. */
export async function linkFor(t: TestContext, user: TestContext, personId: Id): Promise<LinkView> {
  const admin = await accessAdministrator(t);
  await seen(user);
  return linkPerson(admin.ctx, { userId: user.session.user.id, personId, reason: 'Test link' });
}

/** Creates `count` Legal Entities on the generic pack and returns their ids. */
export async function testLegalEntities(t: TestContext, count: number): Promise<Id[]> {
  const ids: Id[] = [];
  for (let index = 0; index < count; index += 1) {
    entities += 1;
    const entity = await createLegalEntity(t.ctx, {
      country: 'PT',
      taxId: String(500000000 + entities),
      legalName: `Test Company ${entities}, Lda.`,
      currency: 'EUR',
      timeZone: TimeZone.parse('Europe/Lisbon'),
    });
    ids.push(entity.id);
  }
  return ids;
}
