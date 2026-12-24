/**
 * Processing Registry declarations of operation group `results` of the `payroll` area:
 * `payroll.results`, the Result Versions returned by the processor, the files held until their
 * statements are published, the matching queue and the variances (`payroll_financial`), kept under
 * `payroll.records` as Evidence. A held file's bytes are cleared once its statement is published,
 * the file dismissed or the run closed.
 *
 * Export: the Person's matches and variances (never a file's bytes). Erase (the privacy module's
 * disposal path, per Legal Entity): the Person's held bytes are cleared, their variances deleted
 * and their matches no longer name them.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { ErasureScope, ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { eraseRows, exportRows } from '../runs/privacy-handlers';
import { payrollResultFile, payrollResultLine, payrollResultVersion, payrollStatementMatch, payrollVariance } from './schema';

export const privacy = [
  {
    activity: 'payroll.results',
    purposeKey: 'huvela.payroll.privacy.results',
    dataClasses: ['payroll_financial', 'payroll_restricted'],
    tables: [payrollResultVersion, payrollResultFile, payrollStatementMatch, payrollVariance, payrollResultLine],
    legalBasis: 'legal_obligation',
    retention: 'payroll.records',
    export: async (ctx: OperationContext, personId: Id) => ({
      matches: await exportRows(ctx, payrollStatementMatch, personId),
      variances: await exportRows(ctx, payrollVariance, personId),
      lines: await exportRows(ctx, payrollResultLine, personId),
    }),
    erase: async (ctx: OperationContext, personId: Id, scope: ErasureScope) => {
      const mine = and(
        eq(payrollStatementMatch.organizationId, ctx.organization.id),
        eq(payrollStatementMatch.personId, personId),
        eq(payrollStatementMatch.legalEntityId, scope.legalEntityId),
      );
      const files = await ctx.tx.select({ fileId: payrollStatementMatch.fileId }).from(payrollStatementMatch).where(mine);
      if (files.length > 0) {
        await ctx.tx.update(payrollResultFile)
          .set({ content: null, clearedAt: ctx.clock.now() })
          .where(and(eq(payrollResultFile.organizationId, ctx.organization.id), inArray(payrollResultFile.id, files.map(row => row.fileId))));
      }
      await ctx.tx.update(payrollStatementMatch).set({ personId: null, relationshipId: null }).where(mine);
      await eraseRows(ctx, payrollVariance, personId, scope);
      await eraseRows(ctx, payrollResultLine, personId, scope);
    },
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
