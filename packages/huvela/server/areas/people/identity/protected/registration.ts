/**
 * What the group registers at boot, called from its composition file: its subject kinds, the
 * "Statutory and quota" tab's rule, the quota-expiry due-work handler and the derived rules of the
 * class codes of `protected` (ADR 0008), which the people area's Manifest fragment declares:
 *
 * - `huvela.protected.read`: read under a Grant, or by the person about themself; never by a
 *   manager (a manager reads none of the protected records).
 * - `huvela.protected.manage`: written only under a Grant; never about oneself or one's reports.
 *
 * The Voluntary Self-identification is not read or written under either: it is a self-only record
 * under `huvela.self.use`, whose self write the access kernel registers.
 */
import { and, eq, sql } from 'drizzle-orm';
import { registerCapability } from '../../../../kernel/access';
import { type Id, subjectKinds } from '../../../../kernel/ids';
import { registerWorkHandler } from '../../../../kernel/scheduler';
import { type RecordTabRule, registerRecordTabRule } from '../persons/ports';
import { readAboutPersons } from '../persons/reach';
import { peoplePerson } from '../persons/schema';
import { protectedReleaseKind, quotaEligibilityKind, selfIdentificationKind, statutoryDeclarationKind } from './kinds';
import { onQuotaExpiring, quotaEligibilityExpiringWork } from './work';

/** The "Statutory and quota" tab of the Person Record. */
export const PROTECTED_TAB = 'identity-protected.statutory';

/**
 * Listed for a holder of `huvela.protected.read` whose rule over this Person carries `protected`,
 * never on the person's own record. The probe selects a `null` of class `protected`, so the access
 * module says whether the class is kept and nothing sensitive is returned or logged.
 */
const protectedTab: RecordTabRule = {
  id: PROTECTED_TAB,
  visible: async (ctx, viewer) => {
    if (viewer.self || !viewer.can('huvela.protected.read')) return false;
    const rows = await readAboutPersons<{ id: Id; probe: null }>(ctx, {
      capability: 'huvela.protected.read',
      tables: peoplePerson,
      fields: { probe: ['protected'] },
      query: ({ reached, access }) => ctx.tx.select({ id: peoplePerson.id, probe: sql<null>`null`, ...access })
        .from(peoplePerson)
        .where(and(eq(peoplePerson.organizationId, ctx.organization.id), eq(peoplePerson.id, viewer.personId), reached)) as unknown as Promise<{ id: Id; probe: null }[]>,
    });
    return rows.some(row => !row.accessHidden.includes('probe'));
  },
};

export function registerProtected(): void {
  subjectKinds.register(statutoryDeclarationKind, 'people');
  subjectKinds.register(selfIdentificationKind, 'people');
  subjectKinds.register(quotaEligibilityKind, 'people');
  subjectKinds.register(protectedReleaseKind, 'people');
  registerCapability('huvela.protected.read', { owner: 'people', self: 'read', manager: 'none' });
  registerCapability('huvela.protected.manage', { owner: 'people', self: 'none', manager: 'none' });
  registerRecordTabRule(protectedTab);
  registerWorkHandler(quotaEligibilityExpiringWork, onQuotaExpiring);
}
