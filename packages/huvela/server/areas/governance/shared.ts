/**
 * What the area's files share: names for the screens (Persons through the people port, Host Users
 * through the access kernel), whether the Processing Registry holds one of the area's activities
 * (a test or a bare context may run without it), and the activity codes.
 */
import { seenUserNames } from '../../kernel/access';
import { HuvelaError } from '../../kernel/errors';
import type { OperationContext } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { people } from '../../kernel/people-port';
import { declarations } from '../../kernel/privacy';
import { refuse } from './errors';

export const REQUESTS_ACTIVITY = 'governance.data_subject_requests';
export const CONSENTS_ACTIVITY = 'governance.consents';
export const INCIDENTS_ACTIVITY = 'governance.incident_records';

/** Whether the Processing Registry holds `activity` (it does at boot; a test registers it when it needs it). */
export const registryHolds = (activity: string): boolean => declarations().some(entry => entry.declaration.activity === activity);

/** Everyday names of Persons; none while no people port serves the Organization. */
export async function personNames(ctx: OperationContext, personIds: readonly Id[]): Promise<ReadonlyMap<Id, string>> {
  const ids = [...new Set(personIds)];
  if (ids.length === 0) return new Map();
  try {
    return await people(ctx).displayNames(ctx, { personIds: ids, purpose: 'everyday' });
  }
  catch (error) {
    if (HuvelaError.is(error, 'unsupported')) return new Map();
    throw error;
  }
}

/** Refuses a Person the people port does not know (`unknown_person`, on `field`); accepts any while no port serves the Organization. */
export async function requireKnownPerson(ctx: OperationContext, personId: Id, field: readonly string[] = ['personId']): Promise<void> {
  let names: ReadonlyMap<Id, string>;
  try {
    names = await people(ctx).displayNames(ctx, { personIds: [personId], purpose: 'everyday' });
  }
  catch (error) {
    if (HuvelaError.is(error, 'unsupported')) return;
    throw error;
  }
  if (!names.has(personId)) throw refuse('invalid_input', 'unknown_person', field);
}

/** Names of the Host Users who acted, by id; a user never seen keeps their id. */
export async function userNames(ctx: OperationContext, userIds: readonly (string | null)[]): Promise<ReadonlyMap<string, string>> {
  return seenUserNames(ctx, userIds.filter((id): id is string => id !== null));
}

/** Trimmed text, or `null` when empty. */
export const text = (value: string | null | undefined): string | null => value?.trim() || null;
