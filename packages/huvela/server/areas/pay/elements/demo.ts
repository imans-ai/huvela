/**
 * Operation group `elements`'s part of the `pay` area's demo: the starter set for each Legal Entity
 * of Grupo Taruvel (the Brazilian entities get the Brazil pack's classifications, Lisbon records
 * elements only), with most classifications approved and two left `proposed` (the award and the
 * payroll-deducted loan) so that the classification queue and a blocking finding can be seen.
 */
import type { DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { LocalDate } from '../../../kernel/time';
import { decideClassification, installStarterElements, pendingClassifications, proposeClassification } from './elements';

const LEFT_PROPOSED = new Set(['award', 'worker_credit_instalment']);

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const from = story.date({ months: -3 });
    for (const entity of story.legalEntities) {
      await installStarterElements(ctx, { legalEntityId: entity.id, from });
      for (const item of await pendingClassifications(ctx, { legalEntityId: entity.id })) {
        if (LEFT_PROPOSED.has(item.elementCode)) continue;
        await decideClassification(ctx, { classificationId: item.id, caseId: story.id(`pay:classification-case:${item.id}`), state: 'approved' });
        if (item.elementCode === 'base_salary') {
          const replacement = await proposeClassification(ctx, {
            elementId: item.elementId,
            legalEntityId: entity.id,
            validFrom: LocalDate.startOfMonth(story.date({ months: 2 })),
            active: true,
            packData: { ...item.packData, rubricTable: 'TARUVEL' },
            evidence: 'Fictional processor rubric table update.',
          });
          await decideClassification(ctx, {
            classificationId: replacement.id,
            caseId: replacement.approvalCaseId ?? story.id(`pay:classification-case:${replacement.id}`),
            state: 'approved',
          });
        }
      }
    }
  },
};
