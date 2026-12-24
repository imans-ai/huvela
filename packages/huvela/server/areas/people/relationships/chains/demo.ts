/**
 * Operation group `relationships/chains`'s part of the `people` area's demo: the story's ends and
 * chains, through the group's own write paths with ids derived from story keys.
 *
 * - The terminated sales representative: hired and terminated (dismissal without cause) with the
 *   applied termination, so the record shows an ended relationship with its last day.
 * - The rehire: the first relationship hired and ended by resignation; the second (which the core
 *   group's part already confirmed with its own Registration Number) linked to it as a `rehire`.
 * - The group transfer: the relationship in the logistics company hired and ended by
 *   `group_transfer`; the accountant's relationship in the main company linked to it with the
 *   story's recognised service.
 * - The future resignation: an applied termination whose last day is twelve days ahead, so the
 *   person shows as leaving and the termination can still be cancelled.
 *
 * The successors exist before this part runs (the core group's part confirms every relationship
 * that has not ended), so their links are written as chain Corrections, which keep a reason in the
 * trail. Decisions are applied directly here, as the core group's part confirms hires directly: the
 * demo has no approver to wait for. Every hire carries base pay (`basePayOf`, the core part's
 * table).
 */
import type { DemoRelationship, DemoStory } from '../../../../demo';
import type { CommandContext } from '../../../../kernel/http';
import { withPackCategory } from '../../pack-br/demo';
import { subjectOf } from '../../movements/engine/rows';
import { placementFactsOf } from '../placement/demo';
import { basePayOf } from '../core/demo';
import { applyMovement } from '../core/movements';
import { confirmDraft, insertDraft } from '../core/relationships';
import { findRelationship } from '../core/rows';
import { endedFrom } from './domain/chains';
import { draftEnding } from './ending';
import { applyChainCorrection } from './successors';

/** Hires a story relationship that has already ended and applies its termination on the story's last day. */
async function hireAndEnd(ctx: CommandContext, story: DemoStory, relationship: DemoRelationship): Promise<void> {
  if (relationship.end === null || relationship.endReason === null) return;
  const facts = placementFactsOf(story, relationship);
  await insertDraft(ctx, {
    id: relationship.id,
    movementId: story.id(`relationships-chains:hire:${relationship.key}`),
    personId: relationship.personId,
    legalEntityId: relationship.legalEntityId,
    kind: relationship.kind,
    start: relationship.start,
    contractTerms: withPackCategory(story, relationship, { contractType: 'indefinite' }),
    // A manager named years ago may not have held a relationship then: the unit's head answers.
    facts: { ...facts, ...basePayOf(story, relationship), reporting_line: { mode: 'unit_head' } },
    workEmail: relationship.workEmail,
  });
  await confirmDraft(ctx, await findRelationship(ctx, relationship.id), {});
  await endOnStoryDay(ctx, story, relationship);
}

/** Applies the termination of a confirmed story relationship on its story last day. */
async function endOnStoryDay(ctx: CommandContext, story: DemoStory, relationship: DemoRelationship): Promise<void> {
  if (relationship.end === null || relationship.endReason === null) return;
  // The story's reasons are the starter items; the demo may run before the Catalog defaults.
  const { movement } = await draftEnding(ctx, await findRelationship(ctx, relationship.id), {
    type: 'termination',
    effectiveDate: endedFrom(relationship.end),
    reasonCode: relationship.endReason,
    movementId: story.id(`relationships-chains:termination:${relationship.key}`),
  });
  const { subject } = await subjectOf(ctx, relationship.id, { lock: true });
  await applyMovement(ctx, movement, subject);
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    await hireAndEnd(ctx, story, story.relationship(story.cases.terminated));

    const [firstHire, rehire] = story.cases.rehire.map(key => story.relationship(key));
    if (firstHire && rehire) {
      await hireAndEnd(ctx, story, firstHire);
      await applyChainCorrection(ctx, await findRelationship(ctx, rehire.id), {
        predecessorRelationshipId: firstHire.id,
        successionKind: 'rehire',
        recognisedServiceFrom: null,
        reason: 'Recontratação registrada a partir do histórico anterior ao sistema',
      });
    }

    const [before, after] = story.cases.groupTransfer.map(key => story.relationship(key));
    if (before && after) {
      await hireAndEnd(ctx, story, before);
      await applyChainCorrection(ctx, await findRelationship(ctx, after.id), {
        predecessorRelationshipId: before.id,
        successionKind: 'group_transfer',
        recognisedServiceFrom: after.recognisedServiceFrom ?? before.start,
        reason: 'Transferência entre empresas do grupo registrada a partir do histórico anterior ao sistema',
      });
    }

    await endOnStoryDay(ctx, story, story.relationship(story.cases.futureTermination));
  },
};
