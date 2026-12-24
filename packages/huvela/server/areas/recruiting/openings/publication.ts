import { packFor, portFor } from '../../../kernel/country';
import { type CommandContext, type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { getLegalEntity, listLegalEntities } from '../../../kernel/structure';
import type { Instant } from '../../../kernel/time';
import { actorId, groupErrors } from '../configuration/errors';
import { RECRUITING_CONFIGURE, recruitingToday } from '../configuration/kinds';
import { type PublicationChecklistDefinition, selectionRulesPort } from './ports';

const { refuse, noPermission } = groupErrors('openings');

export interface ChecklistConfirmation {
  readonly legalEntityId: Id;
  readonly pack: string;
  readonly checklistVersion: string;
}

export interface PublicationEvidence {
  readonly pack: string;
  readonly checklistVersion: string;
  readonly status: PublicationChecklistDefinition['status'];
  readonly actor: string;
  readonly at: Instant;
}

function checklistFor(ctx: OperationContext, country: Awaited<ReturnType<typeof getLegalEntity>>['country']) {
  return { ...portFor({ country }, selectionRulesPort, recruitingToday(ctx)).publicationChecklist, pack: packFor({ country }).code };
}

export const publicationChecklist = defineQuery('recruiting.publicationChecklist', async (ctx, input: { legalEntityId: Id }) => {
  if (!ctx.can(RECRUITING_CONFIGURE)) throw noPermission(RECRUITING_CONFIGURE);
  return checklistFor(ctx, (await getLegalEntity(ctx, { id: input.legalEntityId })).country);
});

export const publicationChecklists = defineQuery('recruiting.publicationChecklists', async (ctx, _input: Record<string, never>) => {
  if (!ctx.can(RECRUITING_CONFIGURE)) throw noPermission(RECRUITING_CONFIGURE);
  return (await listLegalEntities(ctx, {})).map(entity => ({ legalEntityId: entity.id, name: entity.displayName, ...checklistFor(ctx, entity.country) }));
});

/** Resolve the pack on the server and refuse a confirmation of a different or superseded checklist. */
export async function confirmPublication(ctx: CommandContext, input: ChecklistConfirmation | undefined): Promise<PublicationEvidence> {
  if (!input) throw refuse('invalid_input', 'publication_checklist_required', ['checklist']);
  const { pack, checklistVersion, status } = checklistFor(ctx, (await getLegalEntity(ctx, { id: input.legalEntityId })).country);
  if (pack !== input.pack || checklistVersion !== input.checklistVersion) throw refuse('invalid_input', 'publication_checklist_changed', ['checklist']);
  return { pack, checklistVersion, status, actor: actorId(ctx), at: ctx.clock.now() };
}
