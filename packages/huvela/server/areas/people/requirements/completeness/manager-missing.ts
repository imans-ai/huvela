/**
 * The Task for HR when a relationship has no manager (the condition, ADR 0016): the management
 * group's due work `people.managerMissing` finds, on its date, a relationship that nobody manages
 * while it is not the top of the tree (an explicit manager who left, a unit with no head up to the
 * root), and runs this reaction. Nobody is reassigned silently: a one-item Checklist of the `tasks`
 * kernel, "choose a manager", is opened for the holders of the HR generalist profile over the
 * relationship. One open Checklist per relationship at a time.
 */
import { recordAuditEvent } from '../../../../kernel/audit';
import type { CommandContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { instantiateChecklist, openChecklistExists, publishTemplateVersion } from '../../../../kernel/tasks';
import type { LocalDate } from '../../../../kernel/time';
import type { ManagerMissingReaction } from '../../management/ports';
import { relationshipKind } from '../../relationships/core/kinds';
import { findRelationship } from '../../relationships/core/rows';
import { HR_PROFILE } from '../documents/raise';

export const MANAGER_MISSING_TEMPLATE = 'people.manager_missing';

async function managerTemplate(ctx: CommandContext): Promise<Id> {
  const version = await publishTemplateVersion(ctx, {
    key: MANAGER_MISSING_TEMPLATE,
    name: 'Choose a manager',
    nameKey: 'huvela.people.requirements_completeness.tasks.manager_missing',
    definition: {
      items: [{
        key: 'choose_manager',
        title: 'Choose a manager',
        titleKey: 'huvela.people.requirements_completeness.tasks.choose_manager',
        owner: { kind: 'profile_holders', profile: HR_PROFILE, dataClass: 'employment' },
        due: { kind: 'relative', amount: 5, unit: 'calendar_days', direction: 'after' },
        evidence: { kind: 'confirmation' },
      }],
      fallback: { kind: 'profile_holders', profile: HR_PROFILE },
    },
  });
  return version.id;
}

/** Opens the HR Task for a relationship the management group found without a manager, unless one is open. */
export async function openManagerMissingTask(ctx: CommandContext, input: { relationshipId: Id; on: LocalDate }): Promise<boolean> {
  const row = await findRelationship(ctx, input.relationshipId).catch(() => null);
  if (!row || row.recordState !== 'confirmed') return false;
  const subject = { kind: relationshipKind, id: row.id };
  if (await openChecklistExists(ctx, { templateKey: MANAGER_MISSING_TEMPLATE, subject })) return false;
  await instantiateChecklist(ctx, {
    templateVersionId: await managerTemplate(ctx),
    anchor: input.on,
    subject: { ...subject, personId: row.personId, relationshipId: row.id, legalEntityId: row.legalEntityId },
  });
  await recordAuditEvent(ctx, {
    action: 'people.manager_missing.task_opened',
    subject: { kind: relationshipKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.id },
  });
  return true;
}

export const managerMissingTask: ManagerMissingReaction = {
  id: 'requirements-completeness.manager_missing_task',
  async react(ctx, input) {
    await openManagerMissingTask(ctx, input);
  },
};
