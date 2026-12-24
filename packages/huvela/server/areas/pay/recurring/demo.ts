/**
 * Operation group `recurring`'s part of the `pay` area's demo: the contractual Recurring Pay
 * Elements agreed with two hires at the Manaus plant, each on a different person and none on the
 * person with two relationships:
 *
 * - the acting maintenance manager's function premium, 40 % of base pay (the share CLT art. 62, II
 *   asks of a position of trust, which `worktime` now reads through `payFacts`);
 * - a maintenance technician's danger premium, 30 % of base pay.
 *
 * They are written from the hire's day with the hire Movement as origin, as if the hire had carried
 * them. The operational lines (alimony, consigned credit, union dues) need their Deduction
 * Authorisations and are the `authorisations` part's.
 */
import type { DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { elementByCode } from '../elements';
import { recordHireElements } from './fact-group';

const LINES = [
  { relationship: 'maintenance-technician-acting', element: 'function_premium', terms: { kind: 'rate_of_base', rate: '0.40' } },
  { relationship: 'maintenance-technician', element: 'danger_premium', terms: { kind: 'rate_of_base', rate: '0.30' } },
] as const;

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    for (const line of LINES) {
      const element = await elementByCode(ctx, line.element);
      if (!element) continue;
      const relationship = story.relationship(`relationship:${line.relationship}`);
      await recordHireElements(ctx, {
        relationshipId: relationship.id,
        legalEntityId: relationship.legalEntityId,
        from: relationship.start,
        movementId: story.id(`relationships-core:hire:${relationship.key}`),
        proposed: { elements: [{ elementId: element.id, terms: line.terms }] },
      });
    }
  },
};
