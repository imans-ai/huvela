/**
 * How a merge of two Persons moves the Person ids the access module stores: every person–user link
 * of the absorbed Person, in force or ended, goes to the survivor. The people area refuses a merge
 * in which both Persons are linked to a Host User, so two links in force never meet here; if they
 * did, the merge is refused rather than joining two humans.
 */
import { and, eq, isNull } from 'drizzle-orm';
import { HuvelaError } from '../errors';
import type { CommandContext } from '../http';
import type { Id } from '../ids';
import type { MergeRepoint } from '../people-port';
import { personUserLink } from './schema';

async function repoint(ctx: CommandContext, input: { readonly from: Id; readonly to: Id }): Promise<void> {
  const organization = eq(personUserLink.organizationId, ctx.organization.id);
  const inForce = (personId: Id) => ctx.tx.select({ id: personUserLink.id }).from(personUserLink)
    .where(and(organization, eq(personUserLink.personId, personId), isNull(personUserLink.unlinkedAt)));
  const [absorbed] = await inForce(input.from);
  const [survivor] = await inForce(input.to);
  if (absorbed && survivor) {
    throw new HuvelaError('domain_rule_violated', { details: { rule: 'both_linked' }, message: 'access: both merged Persons are linked to a Host User' });
  }
  await ctx.tx.update(personUserLink).set({ personId: input.to }).where(and(organization, eq(personUserLink.personId, input.from)));
}

export const accessMergeRepoint: MergeRepoint = { module: 'access', moves: [personUserLink.personId], repoint };
