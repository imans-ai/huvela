/**
 * Person Sources: another area's commands create a Person and write the field
 * groups it needs (a candidate's e-mail and phone) under that area's own capability, so its users
 * need no people capability (ADR 0071: the `recruiter` profile loses `huvela.people.manage`).
 *
 * An area registers its source once, from its composition file, with
 * `registerPersonSource({ id, capability, groups })`; its commands then call
 * `createPersonFromSource(ctx, { source, identity, contact })`. Before the create, the area may show
 * `personSourceDuplicates` for the same draft.
 *
 * Hidden: the write is authorised by the access module under the source's capability, about the
 * new Person and the Legal Entity it is created for (none: an Organization-wide Grant); only the
 * groups the source lists are accepted; each group goes through the personal-data group's own
 * write (its values checked, its policy recorded, the change applied as an HR edit, nobody told);
 * duplicate proposals are read under the source's capability, so they name only Persons the actor
 * reaches, and a contact held by someone outside that reach shows only as a flag.
 */
import type { PermissionCode } from '@imans/app-kit';
import type { DataClass } from '../../../../db/schema/columns';
import { authorize } from '../../../../kernel/access';
import { type CommandContext, defineCommand, defineQuery } from '../../../../kernel/http';
import { type Id, newId } from '../../../../kernel/ids';
import { recordChange } from '../personal-data/changes';
import { FIELD_GROUP_RULES, type FieldGroup, isFieldGroup } from '../personal-data/domain/policy';
import { policyOf } from '../personal-data/policies';
import { servingOf } from '../personal-data/serving';
import { revisionOf } from '../personal-data/stores';
import { parseValues } from '../personal-data/values';
import type { CivilIdentityValues } from './civil-identity';
import { type DraftProposals, type DuplicateDraft, draftProposals } from './duplicates';
import { refuse } from './errors';
import { personToday } from './kinds';
import { type PersonCreated, insertPerson } from './persons';

/** A field group a source may write: any personal-data group but those of the civil identity, which `identity` carries. */
export type PersonSourceGroup = Exclude<FieldGroup, 'names' | 'marital_status' | 'education' | 'nationality' | 'sex' | 'birth'>;

export interface PersonSource {
  /** `<module folder>.<snake_case>`: `recruiting.candidate`. */
  readonly id: string;
  /** The capability the area's commands create Persons and write their groups under: one the area owns. */
  readonly capability: PermissionCode;
  /** The field groups a creation may write besides the civil identity. */
  readonly groups: readonly PersonSourceGroup[];
}

/** The values of each group a creation writes, as the personal-data group takes them (`{ personal_email: { personalEmail } }`). */
export type PersonSourceContact = Readonly<Partial<Record<FieldGroup, Readonly<Record<string, unknown>>>>>;

const SHARED = new Set<string>(['huvela.self.use', 'huvela.team.use']);
const sources = new Map<string, PersonSource>();

/**
 * Registers a Person Source, from the owning area's composition file at boot. Returns its
 * unregistration, for tests. A malformed id, a shared capability, a civil-identity group or a
 * second source under the same id throws.
 */
export function registerPersonSource(source: PersonSource): () => void {
  if (!/^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/.test(source.id)) throw new TypeError(`A Person Source is named <module>.<name>, not "${source.id}"`);
  if (SHARED.has(source.capability)) throw new TypeError(`Person Source ${source.id} must use a capability its module owns, not ${source.capability}`);
  for (const group of source.groups) {
    if (!isFieldGroup(group) || FIELD_GROUP_RULES[group].storage === 'civil_identity') throw new TypeError(`Person Source ${source.id} cannot write the group "${String(group)}"`);
  }
  const taken = sources.get(source.id);
  if (taken && taken !== source) throw new TypeError(`Person Source ${source.id} is registered twice`);
  const frozen = Object.freeze({ ...source, groups: Object.freeze([...source.groups]) });
  sources.set(source.id, frozen);
  return () => {
    if (sources.get(source.id) === frozen) sources.delete(source.id);
  };
}

function sourceOf(id: string): PersonSource {
  const source = sources.get(id);
  if (!source) throw new TypeError(`No Person Source "${id}" is registered`);
  return source;
}

interface CheckedGroup {
  readonly group: FieldGroup;
  readonly values: Record<string, unknown>;
}

/** The groups of a creation, each checked against the source and its own shape. */
function checkedGroups(source: PersonSource, contact: PersonSourceContact): CheckedGroup[] {
  const checked: CheckedGroup[] = [];
  for (const [group, values] of Object.entries(contact)) {
    if (values === undefined) continue;
    if (!isFieldGroup(group) || !(source.groups as readonly string[]).includes(group)) throw refuse('domain_rule_violated', 'group_not_in_source', ['contact', group]);
    checked.push({ group, values: parseValues(group, values) as Record<string, unknown> });
  }
  return checked;
}

/** The draft duplicate proposals compare: the name, the birth date and the contact's e-mail and phones. */
function draftOf(identity: CivilIdentityValues, groups: readonly CheckedGroup[]): DuplicateDraft {
  const values = (group: FieldGroup) => groups.find(item => item.group === group)?.values ?? {};
  const text = (value: unknown) => (typeof value === 'string' && value.length > 0 ? [value] : []);
  const phones = values('personal_phone');
  return {
    legalName: identity.legalName,
    socialName: identity.socialName ?? null,
    birthDate: identity.birthDate ?? null,
    emails: text(values('personal_email').personalEmail),
    phones: [...text(phones.personalPhone), ...text(phones.otherPhone)],
  };
}

export interface PersonFromSourceInput {
  /** The registered source's id. */
  readonly source: string;
  /** A chosen id (an area's demo derives it from a story key); a new one otherwise. */
  readonly id?: Id | null;
  /** The civil identity: the legal name as given, at least. */
  readonly identity: CivilIdentityValues;
  /** The values of the source's groups to write. */
  readonly contact?: PersonSourceContact;
  /**
   * The Legal Entity the Person is created for (the Opening's), which the actor's Grant must cover;
   * none: an Organization-wide Grant must. The Person is not tied to it.
   */
  readonly legalEntityId?: Id | null;
}

export interface PersonFromSource extends DraftProposals {
  readonly person: PersonCreated;
}

/**
 * Creates a Person under a Person Source's capability: the civil identity and the source's groups
 * in one command, and the duplicate proposals for the draft as it was before the create (Persons
 * the actor reaches only). Proposals never stop the create; a group the source does not list is
 * refused and nothing is created.
 */
export const createPersonFromSource = defineCommand('people.createPersonFromSource', async (ctx: CommandContext, input: PersonFromSourceInput): Promise<PersonFromSource> => {
  const source = sourceOf(input.source);
  const groups = checkedGroups(source, input.contact ?? {});
  const id = input.id ?? newId();
  const classes = new Set<DataClass>(['personal_identity']);
  for (const item of groups) classes.add(FIELD_GROUP_RULES[item.group].dataClass);
  await authorize(ctx, { capability: source.capability, subject: { personId: id, legalEntityId: input.legalEntityId ?? null }, classes: [...classes] });
  const proposals = await draftProposals(ctx, source.capability, draftOf(input.identity, groups));
  const person = await insertPerson(ctx, { id, civilIdentity: input.identity }, { reason: `person-source:${source.id}` });
  const today = personToday(ctx);
  const serving = await servingOf(ctx, id, today);
  for (const item of groups) {
    await recordChange(ctx, {
      personId: id,
      group: item.group,
      values: item.values,
      kind: 'change',
      effectiveDate: today,
      evidence: [],
      note: null,
      bySelf: false,
      requesterPersonId: null,
      route: 'apply',
      policy: (await policyOf(ctx, item.group, serving.bounds)).policy,
      expectedRevision: await revisionOf(ctx, id, item.group),
      serving,
      quiet: true,
    });
  }
  return { person, ...proposals };
});

/**
 * The duplicate proposals a creation from this source would return, before it is made (the
 * recruiter sees them first): Persons the actor reaches under the source's capability, and whether
 * a contact also matches someone outside that reach.
 */
export const personSourceDuplicates = defineQuery('people.personSourceDuplicates', async (ctx, input: Omit<PersonFromSourceInput, 'id'>): Promise<DraftProposals> => {
  const source = sourceOf(input.source);
  const groups = checkedGroups(source, input.contact ?? {});
  if (!input.identity.legalName.trim()) return { candidates: [], unreachableMatch: false };
  return draftProposals(ctx, source.capability, draftOf(input.identity, groups));
});
