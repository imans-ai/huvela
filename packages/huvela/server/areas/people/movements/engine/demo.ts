/**
 * Operation group `movements/engine`'s part of the `people` area's demo:
 *
 * - the story's `job_change` of the sales representative, proposed by her manager and pending in
 *   the HR stage of its default route (an Inbox item for the HR persona);
 * - the story's transfer of the developer moving to Manaus, applied and effective thirty days
 *   after the anchor date, and the marketing coordinator's promotion of a year ago, applied;
 * - a future contract change (fewer weekly hours) applied and then cancelled;
 * - a past contract change and the Correction Movement that corrected its hours;
 * - a few more applied contract changes, so that History tabs have content;
 * - a draft for the consequence panel: a quality analyst moving to the plant's administrative
 *   assistant job, a demotion with fewer weekly hours, so it changes two fact groups (assignment
 *   and contract terms), and the Brazil pack's review raises its demotion warning (CLT art. 468)
 *   and asks for the contract amendment's Acceptance.
 *
 * Applied Movements are written through the Movement core as the approved case would write them
 * (the demo has no approver's session), never through a route. A case that needs a placement fact
 * group (`assignment`, `work_setting`) is seeded only once that group is registered; the
 * contract changes use the relationship core's `contract_terms` and always run. Ids come from story
 * keys; customer-typed text is Brazilian Portuguese.
 */
import type { DemoRelationship, DemoStory } from '../../../../demo';
import type { CommandContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import type { MovementType } from '../../relationships/core/domain/movement-types';
import { applyMovement, insertMovement, validateMovement } from '../../relationships/core/movements';
import { factGroup } from '../../relationships/core/ports';
import { applyCorrection } from './apply';
import { cancelApplied, submitDraft } from './engine';
import { type MovementRow, findMovement, subjectOf, updateMovement } from './rows';

const key = (slug: string) => `relationship:${slug}`;

/** A Movement of the demo, as the parts of the area's demo record it. */
export interface Seeded {
  readonly id: Id;
  readonly relationship: DemoRelationship;
  readonly type: MovementType;
  readonly reasonCode: string | null;
  readonly effectiveDate: LocalDate;
  readonly changes: Readonly<Record<string, unknown>>;
}

/** Records a Movement as a draft through the Movement core; `null` when it does not validate (a group not registered yet). */
export async function draft(ctx: CommandContext, input: Seeded): Promise<MovementRow | null> {
  if (LocalDate.compare(input.effectiveDate, input.relationship.start) <= 0) return null;
  if (Object.keys(input.changes).some(code => factGroup(code) === undefined)) return null;
  const { subject } = await subjectOf(ctx, input.relationship.id);
  const validated = await validateMovement(ctx, { subject, type: input.type, effectiveDate: input.effectiveDate, proposed: input.changes, reasonCode: input.reasonCode });
  if (validated.findings.some(finding => finding.severity === 'error')) return null;
  return insertMovement(ctx, { id: input.id, subject, type: input.type, reasonCode: input.reasonCode, effectiveDate: input.effectiveDate, validated });
}

/** Records and applies a Movement as its approved case would. */
export async function applied(ctx: CommandContext, input: Seeded): Promise<MovementRow | null> {
  const row = await draft(ctx, input);
  if (!row) return null;
  const { subject } = await subjectOf(ctx, input.relationship.id);
  return applyMovement(ctx, row, subject);
}

const hours = (weeklyHours: string) => ({ contract_terms: { contractType: 'indefinite', weeklyHours } });

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const find = (relationshipKey: string) => story.relationships.find(item => item.key === relationshipKey);
    const id = (name: string) => story.id(`movements-engine:${name}`);

    // The story's Movements: the pending job change, the future transfer and the past promotion.
    for (const movement of story.movements) {
      const relationship = find(movement.relationshipKey);
      if (!relationship) continue;
      const placement = movement.to;
      const changes: Record<string, unknown> = {};
      if (placement.jobId || placement.unitId) {
        changes.assignment = { unitId: placement.unitId ?? relationship.unitId, jobId: placement.jobId ?? relationship.jobId, functionJobId: relationship.functionId, positionId: null };
      }
      if (placement.establishmentId || placement.workLocationId) {
        changes.work_setting = { establishmentId: placement.establishmentId ?? relationship.establishmentId, workLocationId: placement.workLocationId ?? null, arrangement: 'on_site' };
      }
      const type: MovementType = movement.type === 'promotion' ? 'job_change' : movement.type;
      const seeded: Seeded = { id: movement.id, relationship, type, reasonCode: movement.reasonClass, effectiveDate: movement.effective, changes };
      if (movement.state === 'applied') {
        await applied(ctx, seeded);
        continue;
      }
      const row = await draft(ctx, seeded);
      if (!row) continue;
      const { subject } = await subjectOf(ctx, relationship.id);
      const manager = relationship.managerId ? story.relationships.find(item => item.id === relationship.managerId) : undefined;
      await submitDraft(ctx, row, subject, null, manager ? { requesterPersonId: manager.personId } : {});
    }

    // A future reduction of hours, applied and then cancelled before it took effect.
    const operator3 = find(key('operator-3'));
    if (operator3) {
      const row = await applied(ctx, { id: id('cancelled-hours'), relationship: operator3, type: 'contract_change', reasonCode: 'adjustment', effectiveDate: story.date({ days: 45 }), changes: hours('36') });
      if (row) {
        const { subject } = await subjectOf(ctx, operator3.id);
        await cancelApplied(ctx, row, subject, 'Acordo de redução de jornada desfeito antes de entrar em vigor');
      }
    }

    // A past change of hours recorded as 40 when 42 was agreed, and its Correction Movement.
    const forklift = find(key('forklift-operator'));
    if (forklift) {
      const corrected = await applied(ctx, { id: id('corrected-hours'), relationship: forklift, type: 'contract_change', reasonCode: 'adjustment', effectiveDate: story.date({ days: -120 }), changes: hours('40') });
      if (corrected) {
        const correction = await draft(ctx, { id: id('correction-hours'), relationship: forklift, type: 'contract_change', reasonCode: 'adjustment', effectiveDate: corrected.effectiveDate, changes: hours('42') });
        if (correction) {
          const { subject } = await subjectOf(ctx, forklift.id);
          const pointing = await updateMovement(ctx, correction, { correctsMovementId: corrected.id });
          await applyCorrection(ctx, await findMovement(ctx, pointing.id), subject);
        }
      }
    }

    // More applied changes, so that History tabs have content (the employee persona's own included).
    const more: readonly [string, string, number][] = [
      ['operator', '44', -400],
      ['maintenance-technician', '40', -300],
      ['logistics-assistant', '30', -200],
      ['logistics-assistant', '36', -60],
    ];
    for (const [slug, weekly, days] of more) {
      const relationship = find(key(slug));
      if (!relationship) continue;
      await applied(ctx, { id: id(`hours:${slug}:${days}`), relationship, type: 'contract_change', reasonCode: 'adjustment', effectiveDate: story.date({ days }), changes: hours(weekly) });
    }

    // The consequence panel's draft: two fact groups, a demotion the pack's review warns about.
    const analyst = find(key('quality-analyst-2'));
    const assistant = find(key('plant-assistant'));
    if (analyst && assistant) {
      await draft(ctx, {
        id: id('consequence-draft'),
        relationship: analyst,
        type: 'job_change',
        reasonCode: 'demotion',
        effectiveDate: story.date({ days: 14 }),
        changes: {
          assignment: { unitId: assistant.unitId, jobId: assistant.jobId, functionJobId: null, positionId: null },
          ...hours('40'),
        },
      });
    }
  },
};
