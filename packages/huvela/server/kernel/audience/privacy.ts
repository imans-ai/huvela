/**
 * The personal data the `audience` kernel module holds, as Processing Registry declarations. Read
 * by the composition root.
 *
 * An Audience's criteria are organisational facts and name nobody. Its versions may list Persons by
 * name, to add them or to leave them out (`audience_version_person`): that is who something is
 * addressed to, for telling people of their work and of the employer's communication. The basis is
 * the legitimate interest of the employer in addressing its workforce (no criterion may come from
 * sensitive data); the listing is kept as long as the records of the relationship
 * (`labour.records`) and erased with them. The consumers keep who was invited or obliged in their
 * own records and declare them. Not legal advice.
 */
import { and, asc, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../db/schema/columns';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import { audienceDefinition, audienceVersion, audienceVersionPerson } from './schema';

/** The versions that list a Person, for an access request: the Audience's name, the version and how they are named. */
async function exportListings(ctx: OperationContext, personId: Id): Promise<unknown> {
  return ctx.tx.select({
    audience: audienceDefinition.name,
    version: audienceVersion.number,
    role: audienceVersionPerson.role,
    listedAt: audienceVersionPerson.createdAt,
  }).from(audienceVersionPerson)
    .innerJoin(audienceVersion, and(eq(audienceVersion.organizationId, audienceVersionPerson.organizationId), eq(audienceVersion.id, audienceVersionPerson.versionId)))
    .innerJoin(audienceDefinition, and(eq(audienceDefinition.organizationId, audienceVersion.organizationId), eq(audienceDefinition.id, audienceVersion.audienceId)))
    .where(and(eq(audienceVersionPerson.organizationId, ctx.organization.id), eq(audienceVersionPerson.personId, personId)))
    .orderBy(asc(audienceVersionPerson.createdAt));
}

/** Deletes a Person's listings: the versions then address one Person fewer. */
async function eraseListings(ctx: OperationContext, personId: Id): Promise<void> {
  await ctx.tx.delete(audienceVersionPerson).where(and(eq(audienceVersionPerson.organizationId, ctx.organization.id), eq(audienceVersionPerson.personId, personId)));
}

export const privacy = [
  {
    activity: 'audience.addressing',
    purposeKey: 'huvela.audience.privacy.addressing',
    dataClasses: ['directory'],
    tables: [audienceVersionPerson],
    legalBasis: 'legitimate_interest',
    retention: 'labour.records',
    export: exportListings,
    erase: eraseListings,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
