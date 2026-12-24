/**
 * Operation group `management`'s part of the `people` area's demo:
 *
 * - a Unit Head for every story unit that has one, from the later of the head's start and the
 *   unit's opening, through the group's own write path with ids derived from story keys;
 * - Quality (`cases.vacantHeadship`) with no head, so its people resolve upward to the plant
 *   manager (`inherited`);
 * - Maintenance (`cases.actingManager`) with an Acting Manager over its headship while its head is
 *   away, for the story's period, reviewed by the pack;
 * - the day shift leader covering the manager persona (the production coordinator) from 20 days
 *   ahead for two weeks, so "My team" shows an Acting Manager;
 * - a maintenance technician transferred to Production from 14 days ahead and an operator to
 *   Quality from 21 days ahead, so the persona sees someone coming and someone leaving;
 * - Logistics with an Acting Manager planned over its headship in 40 days, for 15 days (the head's
 *   vacation), so that the unit page shows an appointment whose access diff gains and loses: the
 *   unit's people move from the head to the senior forklift operator and back;
 * - then one rebuild of the projection from the first day anything is recorded, so the manager
 *   persona (the production coordinator) opens a populated "My team".
 *
 * A head whose relationship the story does not seed (an ended or guarded kind) is skipped. Who
 * reports to whom otherwise comes from the placement groups' Assignments and Reporting Lines.
 */
import type { DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { getUnit } from '../../org';
import { findRelationship } from '../relationships/core/rows';
import { applyMovement, insertMovement, validateMovement } from '../relationships/core/movements';
import { insertAppointment } from './appointments';
import { afterManagementChange } from './changes';
import { appointmentKind } from './kinds';

/**
 * "My team": a transfer to another unit `days` ahead, through the Movement core with its validation
 * and audit. Skipped when the story's relationship is not seeded or the Movement does not validate.
 */
async function transfer(ctx: CommandContext, story: DemoStory, input: { key: string; unit: string; days: number }): Promise<void> {
  const relationship = story.relationship(`relationship:${input.key}`);
  const row = await findRelationship(ctx, relationship.id).catch(() => null);
  const entity = story.legalEntities.find(candidate => candidate.id === relationship.legalEntityId);
  if (!row || row.recordState !== 'confirmed' || !entity) return;
  const subject = { id: relationship.id, personId: relationship.personId, legalEntityId: relationship.legalEntityId, country: entity.country, kind: relationship.kind };
  const effectiveDate = story.date({ days: input.days });
  const proposed = { assignment: { unitId: story.unit(`unit:${input.unit}`).id, jobId: relationship.jobId } };
  const validated = await validateMovement(ctx, { subject, type: 'transfer', effectiveDate, proposed });
  if (validated.findings.some(finding => finding.severity === 'error')) return;
  const movement = await insertMovement(ctx, { id: story.id(`management:transfer:${input.key}`), subject, type: 'transfer', reasonCode: null, effectiveDate, validated });
  await applyMovement(ctx, movement, subject);
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const appointed: Id[] = [];
    for (const unit of story.units) {
      if (!unit.headId || !unit.headKey) continue;
      const head = await findRelationship(ctx, unit.headId).catch(() => null);
      if (!head || head.recordState !== 'confirmed') continue;
      const opened = (await getUnit(ctx, { id: unit.id })).openedOn;
      const id = story.id(`management:head:${unit.key}`);
      await insertAppointment(ctx, {
        id,
        role: 'head',
        unitId: unit.id,
        coveredRelationshipId: null,
        relationshipId: head.id,
        from: LocalDate.max(head.startDate, opened),
        until: head.endDate,
      });
      appointed.push(id);
    }
    for (const acting of story.actingAppointments) {
      const holder = await findRelationship(ctx, acting.relationshipId).catch(() => null);
      if (!holder || holder.recordState !== 'confirmed') continue;
      await insertAppointment(ctx, {
        id: acting.id,
        role: 'acting',
        unitId: acting.unitId,
        coveredRelationshipId: null,
        relationshipId: holder.id,
        from: LocalDate.max(acting.from, holder.startDate),
        until: acting.to,
      });
      appointed.push(acting.id);
    }
    // "My team": the day shift leader will cover the manager persona for two weeks, so the
    // persona's page shows an upcoming acting period and the shift leader's card says so.
    const coordinator = await findRelationship(ctx, story.persona('manager').relationshipId).catch(() => null);
    const shiftLeader = await findRelationship(ctx, story.relationship('relationship:shift-leader-day').id).catch(() => null);
    if (coordinator?.recordState === 'confirmed' && shiftLeader?.recordState === 'confirmed') {
      const id = story.id('management:acting:production-coordinator-cover');
      await insertAppointment(ctx, {
        id,
        role: 'acting',
        unitId: null,
        coveredRelationshipId: coordinator.id,
        relationshipId: shiftLeader.id,
        from: story.date({ days: 20 }),
        until: story.date({ days: 33 }),
      });
      appointed.push(id);
    }
    await transfer(ctx, story, { key: 'maintenance-technician-2', unit: 'production', days: 14 });
    await transfer(ctx, story, { key: 'operator-7', unit: 'quality', days: 21 });
    const planned = await plannedActing(ctx, story);
    if (planned) appointed.push(planned);
    const first = story.relationships.map(item => item.start).sort(LocalDate.compare)[0];
    const subject = appointed[0];
    if (!first || !subject) return;
    await afterManagementChange(ctx, { from: first, subject: { kind: appointmentKind, id: subject } });
  },
};

/**
 * The planned cover of Logistics while its head is on vacation: an appointment in the future that
 * moves the unit's people from one manager to another and back, so that its access diff, or the
 * diff of ending it early, has someone gaining and someone losing them.
 */
async function plannedActing(ctx: CommandContext, story: DemoStory): Promise<Id | null> {
  const unit = story.unit('unit:logistics');
  const holder = await findRelationship(ctx, story.relationship('relationship:forklift-operator').id).catch(() => null);
  if (!holder || holder.recordState !== 'confirmed') return null;
  const id = story.id('management:acting:logistics-vacation');
  await insertAppointment(ctx, {
    id,
    role: 'acting',
    unitId: unit.id,
    coveredRelationshipId: null,
    relationshipId: holder.id,
    from: story.date({ days: 40 }),
    until: story.date({ days: 54 }),
  });
  return id;
}
