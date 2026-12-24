/**
 * The Involvement Rule (ADR 0174, amending ADR 0071 and ADR 0104): the one derived rule beside the
 * self rule and the reporting-line rule. A person reads the records of work they take part in (a
 * Hiring Team's Candidacies, a review they write, a goal they contribute to, a class they teach),
 * with Data Classes fixed per role in code.
 *
 * An area registers it from its composition file, under capability codes it owns:
 *
 * ```ts
 * registerInvolvementRule({
 *   id: 'recruiting.hiring_team',
 *   subjectKind: 'candidacy',
 *   roles: { recruiter: ['directory', 'recruitment', 'candidate_pay'], interviewer: ['directory', 'recruitment'] },
 *   capabilities: ['huvela.recruiting.view'],
 *   members: (ctx, actorPersonId) => sql`select ... where person_id = ${actorPersonId}`,
 * });
 * ```
 *
 * `members` returns a select of exactly four columns, in this order: the id of the record (of
 * `subjectKind`), the role, the first day of the membership and the first day after it (`null`:
 * open; ADR 0006). It is SQL composed into the population query, never evaluated over pulled rows;
 * this module applies the dates (as of the access day, as every rule) and the role. A read reaches a
 * row through the rule when it uses one of the rule's capabilities, names the rule's subject kind
 * and gives the `record` subject column; the row is read under one role at a time (the one that
 * keeps the most fields), never added to a Grant or another rule, and the access log names the
 * rule's id.
 *
 * Refused at registration (at boot): an id outside the grammar `<module folder>.<snake_case>`,
 * whose module is the owner; a capability its owner did not register with `registerCapability`
 * first, a shared code (`huvela.self.use`, `huvela.team.use`) and a Grant-only code; an unknown
 * Data Class; another rule under the same id. The same registration again is harmless (the
 * composition root may run more than once in a process).
 */
import type { SQL } from 'drizzle-orm';
import { type DataClass, isDataClass } from '../../db/schema/columns';
import type { OperationContext } from '../http';
import type { Id, SubjectKind } from '../ids';
import { SHARED_CAPABILITIES, capabilityOwner } from './capabilities';
import { GRANT_ONLY_CAPABILITIES, type InvolvementFacts } from './domain/rules';

export interface InvolvementRule {
  /** `<module folder>.<snake_case>` (`recruiting.hiring_team`); the module is the owner. */
  readonly id: string;
  /** The kind of the records the rule reaches (`candidacy`, `goal`, `training_session`). */
  readonly subjectKind: SubjectKind | string;
  /** The classes each role reads, fixed in code. */
  readonly roles: Readonly<Record<string, readonly DataClass[]>>;
  /** The capabilities the rule reaches records under: codes its owner registered. */
  readonly capabilities: readonly string[];
  /**
   * The actor's memberships: a select of four columns, in order, record id, role, first day, first
   * day after (null: open). The actor is a linked Person.
   */
  members(ctx: OperationContext, actorPersonId: Id): SQL | Promise<SQL>;
}

/** One registration, as the boot test and diagnostics read it. */
export interface InvolvementRegistration extends InvolvementFacts {
  readonly owner: string;
  readonly subjectKind: string;
  readonly capabilities: readonly string[];
}

interface Registered extends InvolvementRegistration {
  readonly members: InvolvementRule['members'];
}

const ID = /^([a-z][a-z0-9]*(?:-[a-z0-9]+)*)\.[a-z][a-z0-9_]*$/;
const NAME = /^[a-z][a-z0-9_]*$/;

const registered = new Map<string, Registered>();

const contentOf = (item: Pick<InvolvementRegistration, 'subjectKind' | 'roles' | 'capabilities'>) =>
  JSON.stringify({ subjectKind: item.subjectKind, roles: item.roles, capabilities: item.capabilities });

/** Registers an Involvement Rule; called from the owner's composition file. Returns the unregistration, for tests. */
export function registerInvolvementRule(rule: InvolvementRule): () => void {
  const owner = ID.exec(rule.id)?.[1];
  if (!owner) throw new TypeError(`An Involvement Rule's id is <module folder>.<snake_case>, not "${rule.id}"`);
  if (owner === 'access') throw new TypeError(`${rule.id}: the access module's rules are built in, not registered`);
  const subjectKind = String(rule.subjectKind);
  if (!NAME.test(subjectKind)) throw new TypeError(`${rule.id}: the subject kind is snake_case, not "${subjectKind}"`);
  const roleNames = Object.keys(rule.roles).sort();
  if (roleNames.length === 0) throw new TypeError(`${rule.id}: an Involvement Rule names at least one role`);
  const roles: Record<string, readonly DataClass[]> = {};
  for (const role of roleNames) {
    if (!NAME.test(role)) throw new TypeError(`${rule.id}: a role is snake_case, not "${role}"`);
    const classes = [...new Set(rule.roles[role] ?? [])];
    const stray = classes.find(item => !isDataClass(item));
    if (stray !== undefined) throw new TypeError(`${rule.id}: ${String(stray)} is not a Data Class`);
    roles[role] = Object.freeze(classes.sort());
  }
  const capabilities = [...new Set(rule.capabilities)].sort();
  if (capabilities.length === 0) throw new TypeError(`${rule.id}: an Involvement Rule reaches records under at least one capability`);
  for (const code of capabilities) {
    if (Object.hasOwn(SHARED_CAPABILITIES, code)) {
      throw new TypeError(`${code} belongs to access: ${rule.id} reaches records under a capability code of ${owner}'s own`);
    }
    if ((GRANT_ONLY_CAPABILITIES as readonly string[]).includes(code)) throw new TypeError(`${code} works only through a Grant naming it: no derived rule may reach it`);
    const codeOwner = capabilityOwner(code);
    if (codeOwner === null) throw new TypeError(`${rule.id}: ${owner} registers ${code} with registerCapability before an Involvement Rule uses it`);
    if (codeOwner !== owner) throw new TypeError(`Capability ${code} is owned by ${codeOwner}: ${rule.id} may not reach records under it`);
  }
  const frozen: Registered = Object.freeze({
    id: rule.id,
    owner,
    subjectKind,
    roles: Object.freeze(roles),
    capabilities: Object.freeze(capabilities),
    members: rule.members,
  });
  const existing = registered.get(rule.id);
  if (existing) {
    if (contentOf(existing) !== contentOf(frozen)) throw new TypeError(`Involvement Rule ${rule.id} is already registered with other roles, capabilities or subject kind`);
    return () => {};
  }
  registered.set(rule.id, frozen);
  return () => {
    if (registered.get(rule.id) === frozen) registered.delete(rule.id);
  };
}

/** The Involvement Rules a read under `capability` about records of `subjectKind` may use. */
export function involvementRulesFor(capability: string, subjectKind: string | null): readonly Registered[] {
  if (subjectKind === null) return [];
  return [...registered.values()].filter(item => item.subjectKind === subjectKind && item.capabilities.includes(capability));
}

/** The members query of a registered rule. */
export function membersOf(id: string): InvolvementRule['members'] | null {
  return registered.get(id)?.members ?? null;
}

/** Every registration, by id, for the boot test and diagnostics. */
export function involvementRegistrations(): readonly InvolvementRegistration[] {
  return [...registered.values()]
    .map(item => ({ id: item.id, owner: item.owner, subjectKind: item.subjectKind, roles: item.roles, capabilities: item.capabilities }))
    .sort((a, b) => a.id.localeCompare(b.id));
}
