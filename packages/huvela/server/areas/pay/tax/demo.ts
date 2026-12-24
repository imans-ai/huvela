/**
 * Operation group `tax`'s part of the `pay` area's demo: one worker of Taruvel Indústria with a
 * second job elsewhere. The payroll analyst persona records the Tax Profile (concurrent employment:
 * this employer withholds on the difference up to the ceiling) and the declaration of the other
 * employer's remuneration for last month and for this month, through the entry point. The other
 * employer's CNPJ is fictional.
 */
import type { PermissionCode } from '@imans/app-kit';
import { type DemoStory, asPersona } from '../../../demo';
import { myAccess } from '../../../kernel/access';
import type { CommandContext } from '../../../kernel/http';
import { LocalDate } from '../../../kernel/time';
import { saveDeclaration, saveTaxProfile } from './tax';

const PERMISSIONS: readonly PermissionCode[] = ['huvela.pay.view', 'huvela.pay.manage', 'huvela.payroll_financial.read'];

const firstOfMonth = (date: LocalDate) => LocalDate.parse(`${date.slice(0, 7)}-01`);

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const worker = story.relationship('relationship:finance-assistant');
    const other = story.fictionalCnpj('pay-tax:other-employer').replace(/\D/g, '');
    await asPersona(ctx, { story, persona: 'payroll_analyst', permissions: PERMISSIONS }, async (as) => {
      // A load without the pay area's reference defaults gives the analyst no `huvela.pay.manage`: nothing is recorded.
      if (!(await myAccess(as, {})).grantCapabilities.includes('huvela.pay.manage')) return;
      const thisMonth = firstOfMonth(story.anchor);
      const lastMonth = LocalDate.addMonths(thisMonth, -1);
      await saveTaxProfile(as, { relationshipId: worker.id, from: lastMonth, packData: { concurrentEmployment: true, contributionIndicator: '2' } });
      await saveDeclaration(as, { relationshipId: worker.id, kind: 'other_employers_remuneration', periodStart: lastMonth, declaredOn: lastMonth, packData: { employerTaxId: other, category: '101', remuneration: '2100.00' } });
      await saveDeclaration(as, { relationshipId: worker.id, kind: 'other_employers_remuneration', periodStart: thisMonth, declaredOn: LocalDate.min(story.anchor, thisMonth), packData: { employerTaxId: other, category: '101', remuneration: '2150.00' } });
    });
  },
};
