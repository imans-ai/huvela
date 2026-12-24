/**
 * The personal data the `access` kernel module holds, as Processing Registry declarations. Read by
 * the composition root.
 *
 * Who may see whose data is itself personal data of the user and of the Person: the links between
 * Host Users and Persons, the Grants given to users (with their reasons), and the users Huvela has
 * seen sign in. The purpose is controlling access to personal data and proving who could see what,
 * which the controller owes as a security measure (LGPD arts. 46 to 49); the basis is the legal
 * obligation. Grants and links are kept, ended, for as long as the access log that names them, so
 * an access can always be explained. The count of clinical opens by non-clinical holders (ADR 0152)
 * names the holder's Host User and Grant, never the Person whose file was opened.
 */
import { and, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../db/schema/columns';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import { accessClinicalOpen, accessGrant, accessProfile, accessProfileVersion, accessSeenUser, personUserLink } from './schema';

/** A Person's links, and the users and Grants behind them, for an access request. */
async function exportLinks(ctx: OperationContext, personId: Id): Promise<unknown> {
  const links = await ctx.tx.select().from(personUserLink)
    .where(and(eq(personUserLink.organizationId, ctx.organization.id), eq(personUserLink.personId, personId)));
  const users = [...new Set(links.map(link => link.hostUserId))];
  const grants = [];
  for (const userId of users) {
    grants.push(...await ctx.tx.select().from(accessGrant)
      .where(and(eq(accessGrant.organizationId, ctx.organization.id), eq(accessGrant.hostUserId, userId))));
  }
  const seen = [];
  for (const userId of users) {
    seen.push(...await ctx.tx.select().from(accessSeenUser)
      .where(and(eq(accessSeenUser.organizationId, ctx.organization.id), eq(accessSeenUser.hostUserId, userId))));
  }
  const clinicalOpens = [];
  for (const userId of users) {
    clinicalOpens.push(...await ctx.tx.select().from(accessClinicalOpen)
      .where(and(eq(accessClinicalOpen.organizationId, ctx.organization.id), eq(accessClinicalOpen.hostUserId, userId))));
  }
  return { links, users: seen, grants, clinicalOpens };
}

export const privacy = [
  {
    activity: 'access.control',
    purposeKey: 'huvela.access.privacy.control',
    dataClasses: ['directory'],
    tables: [personUserLink, accessGrant, accessSeenUser, accessProfile, accessProfileVersion, accessClinicalOpen],
    legalBasis: 'legal_obligation',
    retention: 'access.control',
    export: exportLinks,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
