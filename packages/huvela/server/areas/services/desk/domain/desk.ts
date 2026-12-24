/**
 * The pure rules of a Desk (ADR 0091): what its definition may hold, and how the first key (being
 * one of its Desk Agents) is read from it.
 *
 * - A Desk names the Access Profiles whose holders are its Desk Agents, by profile key. The
 *   `administrator` profile is refused: the administrator makes nobody a Desk Agent.
 * - `members` narrows them to named Persons; `null` keeps every holder. A Desk that receives a
 *   restricted Service must have a list, which may be empty (nobody covers it yet: a routing gap).
 * - Desk Leads are named Persons. A lead reads content only with both keys like any agent, so a
 *   Desk with a member list names its leads among its members.
 */

/** A Desk's key: snake_case, unique in the Organization (`hr`, `payroll`). */
const KEY = /^[a-z][a-z0-9_]{0,39}$/;
/** An Access Profile's key, as the access module stores it (a default's code, or a customer profile's id). */
const PROFILE_KEY = /^[a-z0-9][a-z0-9_.-]{0,79}$/;

export const MAX_DESK_NAME = 120;
export const MAX_DESK_PROFILES = 10;
export const MAX_DESK_MEMBERS = 200;
export const MAX_DESK_LEADS = 20;

/** The profiles that never make a Desk Agent (ADR 0091: the administrator profile and break-glass make nobody an agent). */
export const NEVER_AGENT_PROFILES = ['administrator'] as const;

export interface DeskDefinition {
  readonly key: string;
  readonly name: string;
  readonly profiles: readonly string[];
  readonly members: readonly string[] | null;
  readonly leads: readonly string[];
  readonly fallback: boolean;
}

export interface DeskInput {
  readonly key?: unknown;
  readonly name?: unknown;
  readonly profiles?: unknown;
  readonly members?: unknown;
  readonly leads?: unknown;
  readonly fallback?: unknown;
}

export type DeskProblem = { readonly rule: string; readonly field: readonly (string | number)[]; readonly params?: Readonly<Record<string, string | number>> };

const unique = (values: readonly string[]) => [...new Set(values)];

function idList(value: unknown, field: string, max: number): string[] | DeskProblem {
  if (!Array.isArray(value) || !value.every(item => typeof item === 'string' && item !== '')) return { rule: 'person_list', field: [field] };
  const list = unique(value as string[]);
  if (list.length > max) return { rule: 'too_many', field: [field], params: { max } };
  return list;
}

/** The definition, cleaned, or the first problem found. */
export function checkDesk(input: DeskInput): DeskDefinition | DeskProblem {
  if (typeof input.key !== 'string' || !KEY.test(input.key)) return { rule: 'desk_key', field: ['key'] };
  const name = typeof input.name === 'string' ? input.name.trim().replace(/\s+/g, ' ') : '';
  if (name === '') return { rule: 'name_required', field: ['name'] };
  if ([...name].length > MAX_DESK_NAME) return { rule: 'name_too_long', field: ['name'], params: { max: MAX_DESK_NAME } };
  const profiles = input.profiles ?? [];
  if (!Array.isArray(profiles) || !profiles.every(item => typeof item === 'string' && PROFILE_KEY.test(item))) return { rule: 'profile_list', field: ['profiles'] };
  const cleanProfiles = unique(profiles as string[]);
  if (cleanProfiles.length === 0) return { rule: 'profile_required', field: ['profiles'] };
  if (cleanProfiles.length > MAX_DESK_PROFILES) return { rule: 'too_many', field: ['profiles'], params: { max: MAX_DESK_PROFILES } };
  const never = cleanProfiles.find(item => (NEVER_AGENT_PROFILES as readonly string[]).includes(item));
  if (never) return { rule: 'profile_never_agent', field: ['profiles'], params: { profile: never } };
  let members: string[] | null = null;
  if (input.members !== null && input.members !== undefined) {
    const list = idList(input.members, 'members', MAX_DESK_MEMBERS);
    if (!Array.isArray(list)) return list;
    members = list;
  }
  const leads = idList(input.leads ?? [], 'leads', MAX_DESK_LEADS);
  if (!Array.isArray(leads)) return leads;
  if (members !== null) {
    const outside = leads.findIndex(lead => !members!.includes(lead));
    if (outside >= 0) return { rule: 'lead_not_member', field: ['leads', outside] };
  }
  if (input.fallback !== undefined && typeof input.fallback !== 'boolean') return { rule: 'fallback_flag', field: ['fallback'] };
  return { key: input.key, name, profiles: cleanProfiles, members, leads, fallback: input.fallback === true };
}

export const isDeskProblem = (value: DeskDefinition | DeskProblem): value is DeskProblem => 'rule' in value;

/**
 * The first key, from the Desk's side: whether a person who holds one of the Desk's profiles is one
 * of its Desk Agents. The access module answers whether they hold the profile; this answers the
 * member list.
 */
export function onMemberList(desk: Pick<DeskDefinition, 'members'>, personId: string | null): boolean {
  if (desk.members === null) return true;
  return personId !== null && desk.members.includes(personId);
}
