/**
 * The countries' survey notes (`climate.surveyNotes`), read for the templates and the invitations:
 * the notes of every country the Legal Entities in question are in, each key once, in pack order. A
 * country whose pack does not implement the port adds nothing.
 */
import { linkedPersonOf } from '../../../kernel/access';
import { portFor } from '../../../kernel/country';
import { HuvelaError } from '../../../kernel/errors';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { listLegalEntities } from '../../../kernel/structure';
import { climateToday } from './kinds';
import { type SurveyNotes, surveyNotesPort } from './ports';

async function notesOf(ctx: OperationContext, pick: (entityId: Id) => boolean, part: keyof SurveyNotes): Promise<readonly string[]> {
  const on = climateToday(ctx);
  const countries = new Set<string>();
  for (const entity of await listLegalEntities(ctx, { includeInactive: true })) {
    if (pick(entity.id)) countries.add(entity.country);
  }
  const keys = new Set<string>();
  for (const country of [...countries].sort()) {
    try {
      for (const key of portFor({ country }, surveyNotesPort, on).notes()[part]) keys.add(key);
    }
    catch (error) {
      if (!HuvelaError.is(error, 'unsupported')) throw error;
    }
  }
  return [...keys];
}

/** The template notes of the countries of the Organization's Legal Entities. */
export function templateNotes(ctx: OperationContext): Promise<readonly string[]> {
  return notesOf(ctx, () => true, 'templates');
}

/** The introduction notes of the countries the viewer is employed in today; none for a User linked to nobody. */
export async function introNotes(ctx: OperationContext): Promise<readonly string[]> {
  const personId = await linkedPersonOf(ctx);
  if (personId === null) return [];
  const on = climateToday(ctx);
  const entities = new Set((await people(ctx).relationshipsOf(ctx, { personId, on })).map(relationship => relationship.legalEntityId));
  if (entities.size === 0) return [];
  return notesOf(ctx, id => entities.has(id), 'intro');
}
