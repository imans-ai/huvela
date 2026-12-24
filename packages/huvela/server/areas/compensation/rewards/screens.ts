import { z } from 'zod';
import { accessContext } from '../../../kernel/access';
import { defineCommand, defineQuery } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { getLegalEntity } from '../../../kernel/structure';
import { Instant, LocalDate } from '../../../kernel/time';
import { personNames } from '../../people';
import { choiceCode, programTermsSchema } from './domain/choice';
import { applyDefaultElections, elections, openWindows, saveElection, submitElection } from './elections';
import { benefitPrograms, publishProgramVersion, saveProgram } from './programs';
import { lifeKinds } from './schema';
import { benefitLifeEvents, confirmLifeEvent, declareLifeEvent, openWindow } from './windows';

const id = Id.schema;
const revision = z.number().int().nonnegative();
const categories = z.array(choiceCode).min(1).max(30);
const window = { programVersionId: id, opensAt: Instant.schema, closesAt: Instant.schema, effectiveFrom: LocalDate.schema };

export const ownChoiceAction = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('save'), electionId: id, codes: z.array(choiceCode).max(100), version: revision }),
  z.strictObject({ action: z.literal('submit'), electionId: id, version: revision }),
  z.strictObject({ action: z.literal('declare'), relationshipId: id, kind: z.enum(lifeKinds), occurredOn: LocalDate.schema, evidenceId: id }),
]);

export const applyOwnChoiceAction = defineCommand('compensation.applyOwnChoiceAction', async (ctx, input: z.infer<typeof ownChoiceAction>) => {
  switch (input.action) {
    case 'save': return saveElection(ctx, input, { expectedVersion: input.version });
    case 'submit': return submitElection(ctx, input, { expectedVersion: input.version });
    case 'declare': return declareLifeEvent(ctx, input);
  }
});

export const myChoices = defineQuery('compensation.myChoices', async (ctx, _input: Record<string, never>) => {
  const windows = await openWindows(ctx, { self: true });
  const own = await elections(ctx, { self: true });
  const access = await accessContext(ctx);
  const roster = access.personId && access.stage === 'worker' ? await people(ctx).relationshipsOf(ctx, { personId: access.personId, on: access.today }) : [];
  const relationships = await Promise.all(roster.map(async row => ({ id: row.relationshipId, name: (await getLegalEntity(ctx, { id: row.legalEntityId })).displayName })));
  return { windows, elections: own, relationships };
});

export const manageChoiceAction = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('program'), id: id.optional(), legalEntityId: id, name: z.string().max(160), terms: programTermsSchema, version: revision }),
  z.strictObject({ action: z.literal('publish'), programId: id, version: revision }),
  z.strictObject({ action: z.literal('window'), ...window, kind: z.enum(['annual', 'new_hire']), relationshipIds: z.array(id).min(1).max(1000) }),
  z.strictObject({ action: z.literal('confirm'), ...window, lifeEventId: id, categories, version: revision }),
  z.strictObject({ action: z.literal('defaults'), windowId: id }),
]);

export const applyManageChoiceAction = defineCommand('compensation.applyManageChoiceAction', async (ctx, input: z.infer<typeof manageChoiceAction>) => {
  switch (input.action) {
    case 'program': return saveProgram(ctx, input, { expectedVersion: input.version });
    case 'publish': return publishProgramVersion(ctx, input, { expectedVersion: input.version });
    case 'window': return openWindow(ctx, input);
    case 'confirm': return confirmLifeEvent(ctx, input, { expectedVersion: input.version });
    case 'defaults': return applyDefaultElections(ctx, input);
  }
});

export const choiceWorkspace = defineQuery('compensation.choiceWorkspace', async (ctx, _input: Record<string, never>) => {
  const programs = await benefitPrograms(ctx, {});
  const choices = await elections(ctx, {});
  const events = await benefitLifeEvents(ctx, {});
  const { names } = await personNames(ctx, { ids: events.flatMap(row => row.personId ? [row.personId] : []), purpose: 'everyday' });
  return { programs, elections: choices, lifeEvents: events.map(({ personId, ...row }) => ({ ...row, personName: personId ? names[personId] ?? null : null })) };
});
