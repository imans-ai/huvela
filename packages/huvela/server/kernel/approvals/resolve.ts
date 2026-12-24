/**
 * Approver resolution (ADR 0007, ADR 0016): the closed vocabulary of approver rules turned into
 * people, through the people port and the access module only. The module reads no people table.
 *
 * - Line manager at level n: `managerOf` as of the day asked. An Acting Manager counts for the
 *   period of the appointment; a Contract Coordinator or a Dotted-line Manager never does (the port
 *   never answers them). No manager: nobody, and the stage goes to the fallback holder. For a batch,
 *   the members must share the manager.
 * - Line manager at level n of a relationship a `relationship` fact names (the Reviewing Manager's
 *   own manager): the same answer of `managerOf`, asked about that relationship instead of the
 *   subject's, and for a batch the same for every member. A case whose fact is empty finds nobody.
 * - Unit Head: the head of the subject's units on the day; for a batch, a head common to every member.
 *   Or the head of the unit a `unit` fact names (a transfer's destination), on the date a `date`
 *   fact names when the rule says so, never one of the case's own relationships.
 * - Holders of an Access Profile in scope: users holding, now, one Grant of the profile that covers
 *   the subject (every member of a batch, in every Legal Entity), or the Legal Entity a typed fact
 *   names, carrying the Data Class the rule asks for.
 * - A named person.
 *
 * Also who may never decide: the requester, the Persons the request is about, the subject's line
 * manager when the Request Type excludes them, and the persons the case excludes (named by the area
 * when it opened the case, or computed by the Request Type from the subject and revision). A case
 * derives exclusions only from its subject's anchors and a batch's members: a case about a payroll
 * run, which names neither a Person nor a relationship, excludes only whom the area names.
 */
import { profileHolders } from '../access';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import { people } from '../people-port';
import { LocalDate } from '../time';
import type { Candidate, Exclusions } from './domain/cases';
import type { ApproverRule, Facts, UnitHeadRule } from './domain/routes';
import type { CaseSubject, RequestType } from './ports';

/** What a rule is resolved against. */
export interface ResolutionScope {
  readonly requestType: RequestType;
  readonly subject: CaseSubject;
  readonly members: readonly Id[] | null;
  readonly facts: Facts;
  /** The area's revision of its record. */
  readonly revision: string;
  /** The persons stored on the case as excluded. */
  readonly excludedPersons: readonly Id[];
  /** The day the stage activates (or today, for a re-check or a re-resolution). */
  readonly on: LocalDate;
}

/** The relationships the rules read: the batch's members, or the subject's relationship. */
function relationshipsOf(scope: ResolutionScope): Id[] {
  if (scope.members) return [...scope.members];
  return scope.subject.relationshipId ? [scope.subject.relationshipId] : [];
}

async function personOf(ctx: OperationContext, relationshipId: Id | null): Promise<Id | null> {
  if (!relationshipId) return null;
  return (await people(ctx).employment(ctx, { relationshipId }))?.personId ?? null;
}

/** The value every list shares, when all of them hold exactly one common value. */
function common(lists: readonly (readonly Id[])[]): Id[] {
  if (lists.length === 0) return [];
  return lists[0]!.filter(item => lists.every(list => list.includes(item)));
}

async function managers(ctx: OperationContext, scope: ResolutionScope, level: number): Promise<Id[]> {
  const relationships = relationshipsOf(scope);
  const found: Id[][] = [];
  for (const relationshipId of relationships) {
    const manager = await people(ctx).managerOf(ctx, { relationshipId, on: scope.on, level });
    found.push(manager.relationshipId ? [manager.relationshipId] : []);
  }
  return common(found);
}

async function managerOfFact(ctx: OperationContext, scope: ResolutionScope, fact: string, level: number): Promise<Id[]> {
  const relationshipId = scope.facts[fact];
  if (typeof relationshipId !== 'string' || relationshipId === '') return [];
  const manager = await people(ctx).managerOf(ctx, { relationshipId: relationshipId as Id, on: scope.on, level });
  return manager.relationshipId ? [manager.relationshipId] : [];
}

async function unitHeads(ctx: OperationContext, scope: ResolutionScope, rule: UnitHeadRule): Promise<Id[]> {
  const on = rule.onFact && LocalDate.is(scope.facts[rule.onFact]) ? scope.facts[rule.onFact] as LocalDate : scope.on;
  const relationships = relationshipsOf(scope);
  if (rule.unitFact) {
    // The head of the unit the case names (a transfer's destination), never the subject themself.
    const unitId = scope.facts[rule.unitFact];
    if (typeof unitId !== 'string' || unitId === '') return [];
    const head = await people(ctx).unitHead(ctx, { unitId: unitId as Id, on });
    return head && !relationships.includes(head) ? [head] : [];
  }
  const found: Id[][] = [];
  for (const relationshipId of relationships) {
    const heads: Id[] = [];
    for (const unitId of await people(ctx).unitsOf(ctx, { relationshipId, on })) {
      const head = await people(ctx).unitHead(ctx, { unitId, on });
      if (head && head !== relationshipId) heads.push(head);
    }
    found.push(heads);
  }
  return common(found);
}

async function relationshipsToPersons(ctx: OperationContext, relationshipIds: readonly Id[]): Promise<Candidate[]> {
  const candidates: Candidate[] = [];
  for (const relationshipId of relationshipIds) {
    const personId = await personOf(ctx, relationshipId);
    if (personId) candidates.push({ personId, userId: null });
  }
  return candidates;
}

/** The people a rule resolves to, before exclusions. */
export async function candidatesOf(ctx: OperationContext, rule: ApproverRule, scope: ResolutionScope): Promise<Candidate[]> {
  switch (rule.kind) {
    case 'line_manager':
      if (scope.requestType.excludeLineManager) return [];
      return relationshipsToPersons(ctx, await managers(ctx, scope, rule.level));
    case 'line_manager_of_fact':
      return relationshipsToPersons(ctx, await managerOfFact(ctx, scope, rule.fact, rule.level));
    case 'unit_head':
      return relationshipsToPersons(ctx, await unitHeads(ctx, scope, rule));
    case 'person':
      return [{ personId: rule.personId, userId: null }];
    case 'profile_holders': {
      const scoped = rule.scopeFact ? scope.facts[rule.scopeFact] : null;
      const subjects = typeof scoped === 'string'
        ? [{ legalEntityId: scoped as Id }]
        : await memberSubjects(ctx, scope);
      if (subjects === null) return [];
      const holders = await profileHolders(ctx, { profile: rule.profile, subjects, dataClass: rule.dataClass ?? null });
      return holders.map(holder => ({ userId: holder.userId, personId: holder.personId }));
    }
  }
}

/** The subjects a holder's Grant must cover: each member with its Legal Entity, or the subject's; `null` when none is known. */
async function memberSubjects(ctx: OperationContext, scope: ResolutionScope): Promise<{ legalEntityId: Id; relationshipId: Id | null }[] | null> {
  if (scope.members) {
    const subjects = [];
    for (const relationshipId of scope.members) {
      const facts = await people(ctx).employment(ctx, { relationshipId });
      if (!facts) return null;
      subjects.push({ legalEntityId: facts.legalEntityId, relationshipId });
    }
    return subjects;
  }
  if (!scope.subject.legalEntityId) return null;
  return [{ legalEntityId: scope.subject.legalEntityId, relationshipId: scope.subject.relationshipId ?? null }];
}

/** For a batch: the holders of a profile covering each member alone, keyed by member, to split a batch nobody covers whole. */
export async function holdersPerMember(ctx: OperationContext, rule: Extract<ApproverRule, { kind: 'profile_holders' }>, members: readonly Id[]): Promise<{ id: Id; holders: Set<string> }[]> {
  const result = [];
  for (const relationshipId of members) {
    const facts = await people(ctx).employment(ctx, { relationshipId });
    const holders = facts
      ? await profileHolders(ctx, { profile: rule.profile, subjects: [{ legalEntityId: facts.legalEntityId, relationshipId }], dataClass: rule.dataClass ?? null })
      : [];
    result.push({ id: relationshipId, holders: new Set(holders.map(holder => holder.userId)) });
  }
  return result;
}

/**
 * The persons a case excludes: those the area named, with those its Request Type computes now from
 * the subject and revision; each once, in a stable order.
 */
export async function excludedPersonsOf(ctx: OperationContext, type: RequestType, input: { subject: CaseSubject; revision: string; named: readonly Id[] }): Promise<Id[]> {
  const computed = type.excludedPersons ? await type.excludedPersons(ctx, { subject: input.subject, revision: input.revision }) : [];
  return [...new Set([...input.named, ...computed])].sort();
}

/**
 * Who may never decide this case: the requester, the subject's Persons, the subject's line managers
 * when the type says so, and the persons the case excludes.
 */
export async function exclusionsOf(ctx: OperationContext, scope: ResolutionScope, requester: Candidate | null): Promise<Exclusions> {
  const personIds = new Set<Id>();
  const userIds = new Set<string>();
  if (requester?.personId) personIds.add(requester.personId);
  if (requester?.userId) userIds.add(requester.userId);
  if (scope.subject.personId) personIds.add(scope.subject.personId);
  for (const relationshipId of relationshipsOf(scope)) {
    const personId = await personOf(ctx, relationshipId);
    if (personId) personIds.add(personId);
    if (scope.requestType.excludeLineManager) {
      const manager = await people(ctx).managerOf(ctx, { relationshipId, on: scope.on });
      const managerPerson = await personOf(ctx, manager.relationshipId);
      if (managerPerson) personIds.add(managerPerson);
      const substantive = manager.substantiveRelationshipId !== manager.relationshipId ? await personOf(ctx, manager.substantiveRelationshipId) : null;
      if (substantive) personIds.add(substantive);
    }
  }
  const declaredPersonIds = await excludedPersonsOf(ctx, scope.requestType, { subject: scope.subject, revision: scope.revision, named: scope.excludedPersons });
  return { userIds: [...userIds], personIds: [...personIds], declaredPersonIds };
}
