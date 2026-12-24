/**
 * What the `audience` kernel module registers at boot, called from its composition file: its
 * subject kind; how far the derived rules reach for `huvela.audiences.use` (neither: names in a
 * preview appear only inside a Grant naming it); and how the Person ids its versions list move when
 * two Persons are merged.
 */
import { and, eq } from 'drizzle-orm';
import { registerCapability } from '../access';
import type { CommandContext } from '../http';
import { type Id, subjectKinds } from '../ids';
import { type MergeRepoint, registerMergeRepoint } from '../people-port';
import { AUDIENCES_USE, audienceKind } from './audiences';
import { audienceVersionPerson } from './schema';

/**
 * Moves the merged-away Person's listings to the survivor. Where a version already names the
 * survivor in the same role, the merged-away row is dropped.
 */
async function repoint(ctx: CommandContext, input: { readonly from: Id; readonly to: Id }): Promise<void> {
  const organization = eq(audienceVersionPerson.organizationId, ctx.organization.id);
  const rows = await ctx.tx.select().from(audienceVersionPerson).where(and(organization, eq(audienceVersionPerson.personId, input.from)));
  for (const row of rows) {
    const [twin] = await ctx.tx.select({ id: audienceVersionPerson.id }).from(audienceVersionPerson).where(and(
      organization,
      eq(audienceVersionPerson.versionId, row.versionId),
      eq(audienceVersionPerson.role, row.role),
      eq(audienceVersionPerson.personId, input.to),
    ));
    if (twin) await ctx.tx.delete(audienceVersionPerson).where(eq(audienceVersionPerson.id, row.id));
    if (!twin) await ctx.tx.update(audienceVersionPerson).set({ personId: input.to }).where(eq(audienceVersionPerson.id, row.id));
  }
}

const mergeRepoint: MergeRepoint = { module: 'audience', moves: [audienceVersionPerson.personId], repoint };

export function registerAudience(): void {
  subjectKinds.register(audienceKind, 'audience');
  registerCapability(AUDIENCES_USE, { owner: 'audience', self: 'none', manager: 'none' });
  registerMergeRepoint(mergeRepoint);
}
