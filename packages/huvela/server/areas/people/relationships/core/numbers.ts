/**
 * Registration Numbers: unique per Legal Entity forever, allocated at confirmation from the Legal
 * Entity's Registration Series in the format the Organization chose, or typed by HR (a number that
 * already existed), after which the series continues above it. The pack's numbering policy says
 * which kinds are numbered at all, and a contractor or an external worker never is, whatever the
 * pack says. Nothing but these functions writes the number.
 */
import { and, eq, ne } from 'drizzle-orm';
import type { CommandContext, OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { defineNumberSeries, nextNumber, raiseNumberSeries } from '../../../../kernel/numbering';
import { settingValue } from '../../identity/persons/settings';
import { numberingFor } from '../external/domain/guardrails';
import { cleanRegistration, formatRegistration, sequenceOf } from './domain/registration-numbers';
import type { RelationshipKind } from './domain/traits';
import { refuse } from './errors';
import type { PeopleRelationshipPort } from './ports';
import { peopleRelationship } from './schema';
import { formatOf, registrationFormatsSetting } from './settings';

/** One count per Legal Entity; the Organization's format is applied to the sequence by this module. */
export const registrationSeries = defineNumberSeries({ code: 'people.registration_number', scope: ['legalEntityId'], format: '{seq}' });

/** Allocation never loops forever: a series that keeps landing on typed numbers is a data problem. */
const MAX_ATTEMPTS = 50;

async function taken(ctx: OperationContext, legalEntityId: Id, number: string, except: Id): Promise<boolean> {
  const [row] = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship)
    .where(and(
      eq(peopleRelationship.organizationId, ctx.organization.id),
      eq(peopleRelationship.legalEntityId, legalEntityId),
      eq(peopleRelationship.registrationNumber, number),
      ne(peopleRelationship.id, except),
    ))
    .limit(1);
  return row !== undefined;
}

/**
 * The number a relationship gets at confirmation: the typed one, checked unique and read back into
 * the series, or the next of the series; `null` for a kind the pack numbers from no series.
 */
export async function allocateRegistration(
  ctx: CommandContext,
  input: { relationshipId: Id; legalEntityId: Id; kind: RelationshipKind; typed?: string | null; port: PeopleRelationshipPort },
): Promise<string | null> {
  const policy = numberingFor(input.kind, input.port.numbering[input.kind]);
  const typedRaw = input.typed?.trim() ? input.typed : null;
  if (policy === 'none') {
    if (typedRaw !== null) throw refuse('invalid_input', 'no_registration_for_kind', ['registrationNumber']);
    return null;
  }
  const format = formatOf(await settingValue(ctx, registrationFormatsSetting), input.legalEntityId);
  const scope = { legalEntityId: input.legalEntityId };
  if (typedRaw !== null) {
    const typed = cleanRegistration(typedRaw);
    if (typed === null) throw refuse('invalid_input', 'registration_number_format', ['registrationNumber']);
    if (await taken(ctx, input.legalEntityId, typed, input.relationshipId)) throw refuse('domain_rule_violated', 'registration_number_taken', ['registrationNumber'], { number: typed });
    const sequence = sequenceOf(format, typed);
    if (sequence !== null) await raiseNumberSeries(ctx, registrationSeries, scope, sequence);
    return typed;
  }
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const number = formatRegistration(format, Number(await nextNumber(ctx, registrationSeries, scope)));
    if (!(await taken(ctx, input.legalEntityId, number, input.relationshipId))) return number;
  }
  throw refuse('domain_rule_violated', 'registration_series_exhausted', ['registrationNumber']);
}

/** Checks a corrected number: well formed, unique in the Legal Entity; the series continues above it. */
export async function correctedRegistration(ctx: CommandContext, input: { relationshipId: Id; legalEntityId: Id; typed: string }): Promise<string> {
  const typed = cleanRegistration(input.typed);
  if (typed === null) throw refuse('invalid_input', 'registration_number_format', ['registrationNumber']);
  if (await taken(ctx, input.legalEntityId, typed, input.relationshipId)) throw refuse('domain_rule_violated', 'registration_number_taken', ['registrationNumber'], { number: typed });
  const format = formatOf(await settingValue(ctx, registrationFormatsSetting), input.legalEntityId);
  const sequence = sequenceOf(format, typed);
  if (sequence !== null) await raiseNumberSeries(ctx, registrationSeries, { legalEntityId: input.legalEntityId }, sequence);
  return typed;
}
