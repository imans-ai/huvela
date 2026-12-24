import { and, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import { type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { detachLibrarySteward } from './maintenance';
import { intranetLibraryFolder, intranetLibraryItem, intranetLibraryRevision } from './schema';

const eraseSteward = defineCommand('intranet.eraseLibrarySteward', async (ctx, input: { personId: Id; legalEntityId: Id }) => detachLibrarySteward(ctx, input.personId, input.legalEntityId));

export const privacy = [{
  activity: 'intranet.library', purposeKey: 'huvela.intranetLibrary.privacy', legalBasis: 'legitimate_interest', retention: 'labour.records',
  dataClasses: ['internal_content'], tables: [intranetLibraryFolder, intranetLibraryItem, intranetLibraryRevision],
  async export(ctx, personId) {
    return ctx.tx.select({ id: intranetLibraryItem.id, reviewBy: intranetLibraryItem.reviewBy }).from(intranetLibraryItem)
      .where(and(eq(intranetLibraryItem.organizationId, ctx.organization.id), eq(intranetLibraryItem.stewardPersonId, personId)));
  },
  async erase(ctx, personId, { legalEntityId }) {
    await eraseSteward(ctx, { personId, legalEntityId });
  },
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
