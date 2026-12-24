/**
 * Operation group `movements/batches`'s part of the `people` area's demo ("Demo data": "an applied
 * batch and a draft batch"), drafted through the group's own write path with ids derived from story
 * keys.
 *
 * - Applied: the Finance team (the accountant and the administrative assistant) moved to a hybrid
 *   work arrangement a month before the anchor date, a `transfer` that changes the work setting only,
 *   with the reason "adjustment". It is applied directly, as the relationship core applies the
 *   story's hires: no Approval Case is opened for demo history.
 * - Draft: the Logistics forklift operators and assistant reporting to the Logistics manager by name
 *   from next month, a `reporting_change` waiting to be submitted.
 * - Draft with errors: two production operators moving to Maintenance, with two maintenance
 *   technicians picked by mistake. Their rows move nobody, so the batch cannot be submitted until
 *   they are removed.
 */
import type { DemoStory } from '../../../../demo';
import type { CommandContext } from '../../../../kernel/http';
import { applyBatch, insertBatch } from './batches';

const APPLIED = ['relationship:accountant', 'relationship:finance-assistant'];
const DRAFT = ['relationship:forklift-operator', 'relationship:forklift-operator-2', 'relationship:logistics-assistant'];
const REINFORCEMENT = ['relationship:operator-5', 'relationship:operator-6', 'relationship:maintenance-technician', 'relationship:maintenance-technician-2'];

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const applied = await insertBatch(ctx, {
      id: story.id('movements-batches:hybrid-finance'),
      type: 'transfer',
      effectiveDate: story.date({ months: -1 }),
      reasonCode: 'adjustment',
      source: 'filter',
      filter: { relationshipIds: APPLIED.map(key => story.relationship(key).id) },
      common: { work_setting: { arrangement: 'hybrid' } },
      rows: APPLIED.map(key => ({ relationshipId: story.relationship(key).id, changes: null })),
      movementIds: Object.fromEntries(APPLIED.map(key => [story.relationship(key).id, story.id(`movements-batches:hybrid-finance:${key}`)])),
    });
    await applyBatch(ctx, applied, { strict: true });

    const manager = story.relationship('relationship:logistics-manager').id;
    await insertBatch(ctx, {
      id: story.id('movements-batches:logistics-reporting'),
      type: 'reporting_change',
      effectiveDate: story.date({ months: 1 }),
      reasonCode: null,
      source: 'filter',
      filter: { relationshipIds: DRAFT.map(key => story.relationship(key).id) },
      common: { reporting_line: { mode: 'explicit', managerRelationshipId: manager } },
      rows: DRAFT.map(key => ({ relationshipId: story.relationship(key).id, changes: null })),
      movementIds: Object.fromEntries(DRAFT.map(key => [story.relationship(key).id, story.id(`movements-batches:logistics-reporting:${key}`)])),
    });

    // Two operators join Maintenance; two of the people picked are in Maintenance already, so
    // their rows move nobody: errors that pin to the top of the grid and block submission.
    const maintenance = story.unit('unit:maintenance').id;
    await insertBatch(ctx, {
      id: story.id('movements-batches:maintenance-reinforcement'),
      type: 'transfer',
      effectiveDate: story.date({ months: 1, days: 15 }),
      reasonCode: null,
      source: 'filter',
      filter: { relationshipIds: REINFORCEMENT.map(key => story.relationship(key).id) },
      common: { assignment: { unitId: maintenance } },
      rows: REINFORCEMENT.map(key => ({ relationshipId: story.relationship(key).id, changes: null })),
      movementIds: Object.fromEntries(REINFORCEMENT.map(key => [story.relationship(key).id, story.id(`movements-batches:maintenance-reinforcement:${key}`)])),
    });
  },
};
